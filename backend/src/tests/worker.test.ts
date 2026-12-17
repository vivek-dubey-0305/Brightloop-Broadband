import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app";
import { runMigrations } from "../db/migrate";
import { pool } from "../db/pool";
import { EmbeddingProvider } from "../providers/llm.provider";
import { MockEmbeddingProvider } from "../providers/mock.provider";
import { processNextJob } from "../workers/document.worker";

const app = createApp();
const mockEmbeddings = new MockEmbeddingProvider();

class FailingEmbeddingProvider implements EmbeddingProvider {
  async embedDocument(): Promise<number[]> {
    throw new Error("Simulated embedding API outage");
  }
  async embedQuery(): Promise<number[]> {
    throw new Error("Simulated embedding API outage");
  }
}

describe("Background worker reliability and retry", () => {
  beforeEach(async () => {
    await runMigrations();
    await pool.query("TRUNCATE documents CASCADE");
  });

  afterAll(async () => {
    await pool.query("TRUNCATE documents CASCADE");
  });

  it("marks failed document with error and succeeds after POST /api/documents/:id/retry", async () => {
    const upload = await request(app)
      .post("/api/documents")
      .attach("file", Buffer.from("Router E-417 means no fibre signal."), "router.txt");

    expect(upload.status).toBe(202);
    const docId = upload.body.id as string;

    // First attempt fails
    await processNextJob(new FailingEmbeddingProvider());

    const listFailed = await request(app).get("/api/documents");
    expect(listFailed.body.documents[0].status).toBe("failed");
    expect(listFailed.body.documents[0].error).toContain("Simulated embedding API outage");

    // Retry re-queues
    const retry = await request(app).post(`/api/documents/${docId}/retry`);
    expect(retry.status).toBe(202);
    expect(retry.body.status).toBe("queued");

    // Second attempt succeeds
    await processNextJob(mockEmbeddings);

    const listReady = await request(app).get("/api/documents");
    expect(listReady.body.documents[0].status).toBe("ready");
    expect(listReady.body.documents[0].error).toBeNull();
  });

  it("ignores stale pending jobs when a newer version was uploaded", async () => {
    const first = await request(app)
      .post("/api/documents")
      .attach("file", Buffer.from("Version 1 text"), "guide.md");

    // Replace before worker runs v1
    await request(app)
      .post("/api/documents")
      .attach("file", Buffer.from("Version 2 text"), "guide.md");

    // First job (v1) should be skipped cleanly; second job (v2) should index v2
    await processNextJob(mockEmbeddings);
    await processNextJob(mockEmbeddings);

    const chunks = await pool.query<{ content: string; document_version: number }>(
      "SELECT content, document_version FROM document_chunks WHERE document_id = $1",
      [first.body.id]
    );
    expect(chunks.rowCount).toBe(1);
    expect(chunks.rows[0].document_version).toBe(2);
    expect(chunks.rows[0].content).toBe("Version 2 text");
  });
});
