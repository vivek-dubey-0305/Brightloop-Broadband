import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app";
import { env } from "../config/env";
import { runMigrations } from "../db/migrate";
import { pool } from "../db/pool";
import { MockEmbeddingProvider } from "../providers/mock.provider";
import { retrieveRelevantChunks } from "../services/retrieval.service";
import { processNextJob } from "../workers/document.worker";

const app = createApp();
const mockEmbeddings = new MockEmbeddingProvider();

describe("Document upload, replacement, and deletion", () => {
  beforeEach(async () => {
    await runMigrations();
    await pool.query("TRUNCATE documents CASCADE");
  });

  afterAll(async () => {
    await pool.query("TRUNCATE documents CASCADE");
  });

  it("rejects files larger than MAX_FILE_SIZE_BYTES (1 MB)", async () => {
    const oversized = Buffer.alloc(env.MAX_FILE_SIZE_BYTES + 1, "a");
    const res = await request(app)
      .post("/api/documents")
      .attach("file", oversized, "oversized.md");

    expect(res.status).toBe(413);
    expect(res.body.error).toMatch(/maximum allowed size/i);
  });

  it("rejects unsupported file extensions (.pdf)", async () => {
    const res = await request(app)
      .post("/api/documents")
      .attach("file", Buffer.from("hello"), "policy.pdf");

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/\.md and \.txt/i);
  });

  it("returns 202 queued immediately and replaces old version on duplicate filename", async () => {
    const v1 = await request(app)
      .post("/api/documents")
      .attach("file", Buffer.from("Old refund window is 7 days."), "refund.md");

    expect(v1.status).toBe(202);
    expect(v1.body.status).toBe("queued");

    await processNextJob(mockEmbeddings);

    const v2 = await request(app)
      .post("/api/documents")
      .attach("file", Buffer.from("New refund window is 30 days."), "refund.md");

    expect(v2.status).toBe(202);
    expect(v2.body.id).toBe(v1.body.id);

    // While v2 is still queued, old v1 chunks must NOT be retrievable
    const midRetrieval = await retrieveRelevantChunks("refund window", mockEmbeddings);
    expect(midRetrieval.chunks).toHaveLength(0);

    await processNextJob(mockEmbeddings);

    const afterRetrieval = await retrieveRelevantChunks("refund window", mockEmbeddings);
    expect(afterRetrieval.chunks).toHaveLength(1);
    expect(afterRetrieval.chunks[0].content).toContain("30 days");
    expect(afterRetrieval.chunks[0].content).not.toContain("7 days");
  });

  it("removes document and chunks from retrieval on DELETE", async () => {
    const upload = await request(app)
      .post("/api/documents")
      .attach("file", Buffer.from("Plus plan is Rs 799 per month."), "plans.md");

    await processNextJob(mockEmbeddings);

    const del = await request(app).delete(`/api/documents/${upload.body.id}`);
    expect(del.status).toBe(200);

    const after = await retrieveRelevantChunks("Plus plan price", mockEmbeddings);
    expect(after.chunks).toHaveLength(0);
  });
});
