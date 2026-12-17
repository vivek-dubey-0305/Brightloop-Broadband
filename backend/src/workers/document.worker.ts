import { env } from "../config/env";
import { pool } from "../db/pool";
import { GeminiProvider } from "../providers/gemini.provider";
import { EmbeddingProvider } from "../providers/llm.provider";
import { chunkText } from "../services/chunking.service";

const POLL_INTERVAL_MS = 1500;

function toVectorLiteral(values: number[]): string {
  return `[${values.join(",")}]`;
}

/**
 * Claims and processes at most one pending job from `document_jobs`.
 * Returns true if a job was claimed (even if it failed or was skipped), false if queue was empty.
 */
export async function processNextJob(
  embeddingProvider: EmbeddingProvider
): Promise<boolean> {
  const claimClient = await pool.connect();
  let claimedJob: {
    id: string;
    document_id: string;
    document_version: number;
  } | null = null;
  let documentContent = "";

  try {
    await claimClient.query("BEGIN");

    const jobResult = await claimClient.query<{
      id: string;
      document_id: string;
      document_version: number;
    }>(
      `SELECT id, document_id, document_version
       FROM document_jobs
       WHERE status = 'pending' AND available_at <= NOW()
       ORDER BY created_at ASC
       LIMIT 1
       FOR UPDATE SKIP LOCKED`
    );

    if (!jobResult.rowCount || jobResult.rowCount === 0) {
      await claimClient.query("COMMIT");
      return false;
    }

    const job = jobResult.rows[0];
    const docResult = await claimClient.query<{
      id: string;
      version: number;
      content: string;
    }>("SELECT id, version, content FROM documents WHERE id = $1 FOR UPDATE", [
      job.document_id,
    ]);

    // Document was deleted or superseded by a newer upload
    if (
      !docResult.rowCount ||
      docResult.rowCount === 0 ||
      docResult.rows[0].version !== job.document_version
    ) {
      await claimClient.query(
        `UPDATE document_jobs
         SET status = 'completed', updated_at = NOW()
         WHERE id = $1`,
        [job.id]
      );
      await claimClient.query("COMMIT");
      return true;
    }

    documentContent = docResult.rows[0].content;
    claimedJob = job;

    await claimClient.query(
      `UPDATE document_jobs
       SET status = 'processing', attempts = attempts + 1, updated_at = NOW()
       WHERE id = $1`,
      [job.id]
    );
    await claimClient.query(
      `UPDATE documents
       SET status = 'processing', error = NULL, updated_at = NOW()
       WHERE id = $1 AND version = $2`,
      [job.document_id, job.document_version]
    );

    await claimClient.query("COMMIT");
  } catch (err) {
    await claimClient.query("ROLLBACK");
    throw err;
  } finally {
    claimClient.release();
  }

  if (!claimedJob) {
    return false;
  }

  try {
    const chunks = chunkText(documentContent);
    if (chunks.length === 0) {
      throw new Error("Document produced no processable text chunks.");
    }

    const embeddings: number[][] = [];
    for (const chunk of chunks) {
      const vector = await embeddingProvider.embedDocument(chunk.content);
      if (vector.length !== env.EMBEDDING_DIMENSIONS) {
        throw new Error(
          `Expected ${env.EMBEDDING_DIMENSIONS}-dim embedding, got ${vector.length}.`
        );
      }
      embeddings.push(vector);
    }

    const saveClient = await pool.connect();
    try {
      await saveClient.query("BEGIN");

      // Re-verify document still exists and version has not changed during embedding
      const currentDoc = await saveClient.query<{ version: number }>(
        "SELECT version FROM documents WHERE id = $1 FOR UPDATE",
        [claimedJob.document_id]
      );

      if (
        !currentDoc.rowCount ||
        currentDoc.rowCount === 0 ||
        currentDoc.rows[0].version !== claimedJob.document_version
      ) {
        await saveClient.query(
          `UPDATE document_jobs
           SET status = 'completed', updated_at = NOW()
           WHERE id = $1`,
          [claimedJob.id]
        );
        await saveClient.query("COMMIT");
        return true;
      }

      await saveClient.query(
        "DELETE FROM document_chunks WHERE document_id = $1 AND document_version = $2",
        [claimedJob.document_id, claimedJob.document_version]
      );

      for (let i = 0; i < chunks.length; i++) {
        const chunk = chunks[i];
        await saveClient.query(
          `INSERT INTO document_chunks
             (document_id, document_version, chunk_index, content, embedding, char_start, char_end)
           VALUES ($1, $2, $3, $4, $5::vector, $6, $7)`,
          [
            claimedJob.document_id,
            claimedJob.document_version,
            chunk.chunkIndex,
            chunk.content,
            toVectorLiteral(embeddings[i]),
            chunk.charStart,
            chunk.charEnd,
          ]
        );
      }

      await saveClient.query(
        `UPDATE documents
         SET status = 'ready', error = NULL, updated_at = NOW()
         WHERE id = $1 AND version = $2`,
        [claimedJob.document_id, claimedJob.document_version]
      );
      await saveClient.query(
        `UPDATE document_jobs
         SET status = 'completed', last_error = NULL, updated_at = NOW()
         WHERE id = $1`,
        [claimedJob.id]
      );

      await saveClient.query("COMMIT");
    } catch (err) {
      await saveClient.query("ROLLBACK");
      throw err;
    } finally {
      saveClient.release();
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown processing error";
    console.error(
      `Job ${claimedJob.id} failed for document ${claimedJob.document_id}:`,
      message
    );

    await pool.query(
      `UPDATE document_jobs
       SET status = 'failed', last_error = $2, updated_at = NOW()
       WHERE id = $1`,
      [claimedJob.id, message]
    );
    await pool.query(
      `UPDATE documents
       SET status = 'failed', error = $3, updated_at = NOW()
       WHERE id = $1 AND version = $2`,
      [claimedJob.document_id, claimedJob.document_version, message]
    );
  }

  return true;
}

/**
 * Starts the background worker polling loop until SIGINT/SIGTERM.
 */
export async function startWorkerLoop(
  embeddingProvider: EmbeddingProvider = new GeminiProvider()
): Promise<void> {
  let stopping = false;

  const stop = () => {
    stopping = true;
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);

  console.log("Brightloop document worker started.");

  while (!stopping) {
    try {
      const processed = await processNextJob(embeddingProvider);
      if (processed) {
        continue;
      }
    } catch (err) {
      console.error("Worker loop error:", err);
    }

    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }

  await pool.end();
  console.log("Brightloop document worker stopped.");
}

if (require.main === module) {
  startWorkerLoop().catch(async (err) => {
    console.error("Fatal worker error:", err);
    await pool.end();
    process.exit(1);
  });
}
