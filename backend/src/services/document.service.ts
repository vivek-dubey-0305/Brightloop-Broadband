import crypto from "node:crypto";
import path from "node:path";
import { env } from "../config/env";
import { pool } from "../db/pool";
import { DocumentStatus, DocumentSummary } from "../models/types";

const ALLOWED_EXTENSIONS = new Set([".md", ".txt"]);
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class HttpError extends Error {
  constructor(public readonly statusCode: number, message: string) {
    super(message);
    this.name = "HttpError";
  }
}

export function assertValidUuid(id: string): void {
  if (!UUID_REGEX.test(id)) {
    throw new HttpError(400, "Invalid document ID format.");
  }
}

function sanitizeFilename(rawName: string): { displayName: string; normalizedName: string } {
  const base = path.basename(rawName).trim();
  const ext = path.extname(base).toLowerCase();

  if (!base || !ALLOWED_EXTENSIONS.has(ext)) {
    throw new HttpError(400, "Only .md and .txt files are supported.");
  }

  return {
    displayName: base,
    normalizedName: base.toLowerCase(),
  };
}

/**
 * Validates and persists an uploaded document, replacing any existing document
 * with the same normalized filename in a single transaction, and enqueues a job.
 */
export async function ingestUploadedDocument(
  originalName: string,
  fileBuffer: Buffer
): Promise<{ id: string; name: string; status: DocumentStatus }> {
  if (fileBuffer.byteLength === 0) {
    throw new HttpError(400, "Uploaded file is empty.");
  }
  if (fileBuffer.byteLength > env.MAX_FILE_SIZE_BYTES) {
    throw new HttpError(
      413,
      `File exceeds maximum allowed size of ${env.MAX_FILE_SIZE_BYTES} bytes.`
    );
  }

  const { displayName, normalizedName } = sanitizeFilename(originalName);
  const content = fileBuffer.toString("utf8");
  if (content.includes("\u0000")) {
    throw new HttpError(400, "File must be valid UTF-8 plain text or Markdown.");
  }

  const checksum = crypto.createHash("sha256").update(content, "utf8").digest("hex");
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const existing = await client.query<{ id: string; version: number }>(
      "SELECT id, version FROM documents WHERE normalized_name = $1 FOR UPDATE",
      [normalizedName]
    );

    let documentId: string;
    let nextVersion: number;

    if (existing.rowCount && existing.rowCount > 0) {
      documentId = existing.rows[0].id;
      nextVersion = existing.rows[0].version + 1;

      // Immediately remove old indexed chunks so stale content can never be retrieved
      await client.query("DELETE FROM document_chunks WHERE document_id = $1", [
        documentId,
      ]);

      await client.query(
        `UPDATE documents
         SET name = $1,
             version = $2,
             content = $3,
             status = 'queued',
             error = NULL,
             checksum = $4,
             updated_at = NOW()
         WHERE id = $5`,
        [displayName, nextVersion, content, checksum, documentId]
      );
    } else {
      nextVersion = 1;
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO documents (name, normalized_name, version, content, status, checksum)
         VALUES ($1, $2, $3, $4, 'queued', $5)
         RETURNING id`,
        [displayName, normalizedName, nextVersion, content, checksum]
      );
      documentId = inserted.rows[0].id;
    }

    await client.query(
      `INSERT INTO document_jobs (document_id, document_version, status)
       VALUES ($1, $2, 'pending')`,
      [documentId, nextVersion]
    );

    await client.query("COMMIT");

    return {
      id: documentId,
      name: displayName,
      status: "queued",
    };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Lists all documents ordered by most recently updated first.
 */
export async function listAllDocuments(): Promise<DocumentSummary[]> {
  const result = await pool.query<{
    id: string;
    name: string;
    status: DocumentStatus;
    error: string | null;
    version: number;
    created_at: Date;
    updated_at: Date;
  }>(
    `SELECT id, name, status, error, version, created_at, updated_at
     FROM documents
     ORDER BY updated_at DESC`
  );

  return result.rows.map((row) => ({
    id: row.id,
    name: row.name,
    status: row.status,
    error: row.error,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  }));
}

/**
 * Re-queues a failed document for background processing.
 */
export async function retryFailedDocument(
  id: string
): Promise<{ id: string; name: string; status: DocumentStatus }> {
  assertValidUuid(id);
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const found = await client.query<{
      id: string;
      name: string;
      version: number;
      status: DocumentStatus;
    }>("SELECT id, name, version, status FROM documents WHERE id = $1 FOR UPDATE", [
      id,
    ]);

    if (!found.rowCount || found.rowCount === 0) {
      throw new HttpError(404, "Document not found.");
    }

    const doc = found.rows[0];
    if (doc.status !== "failed") {
      throw new HttpError(
        409,
        `Only failed documents can be retried (current status: ${doc.status}).`
      );
    }

    await client.query(
      `UPDATE documents
       SET status = 'queued', error = NULL, updated_at = NOW()
       WHERE id = $1`,
      [doc.id]
    );

    await client.query(
      `INSERT INTO document_jobs (document_id, document_version, status)
       VALUES ($1, $2, 'pending')`,
      [doc.id, doc.version]
    );

    await client.query("COMMIT");

    return {
      id: doc.id,
      name: doc.name,
      status: "queued",
    };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Deletes a document and cascades to its chunks and jobs.
 */
export async function deleteDocumentById(id: string): Promise<void> {
  assertValidUuid(id);

  const result = await pool.query(
    "DELETE FROM documents WHERE id = $1 RETURNING id",
    [id]
  );

  if (!result.rowCount || result.rowCount === 0) {
    throw new HttpError(404, "Document not found.");
  }
}
