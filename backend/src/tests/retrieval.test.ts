import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app";
import { runMigrations } from "../db/migrate";
import { pool } from "../db/pool";
import { Citation } from "../models/types";
import { MockEmbeddingProvider, MockLLMProvider } from "../providers/mock.provider";
import { answerQuestionStream, REFUSAL_MESSAGE } from "../services/answer.service";
import { processNextJob } from "../workers/document.worker";

const app = createApp();
const mockEmbeddings = new MockEmbeddingProvider();

describe("Retrieval, citation integrity, refusal, and provider failure", () => {
  beforeEach(async () => {
    await runMigrations();
    await pool.query("TRUNCATE documents CASCADE");

    await request(app)
      .post("/api/documents")
      .attach(
        "file",
        Buffer.from(
          "# Refund policy 2026\nCustomers may cancel a new connection and request a refund within 30 days of activation."
        ),
        "refund-policy-2026.md"
      );
    await processNextJob(mockEmbeddings);
  });

  afterAll(async () => {
    await pool.query("TRUNCATE documents CASCADE");
  });

  it("refuses cleanly when no uploaded passage matches the question", async () => {
    const events: Array<{ event: string; payload: unknown }> = [];

    const metrics = await answerQuestionStream(
      "Do you sell TV packages?",
      {
        embeddingProvider: mockEmbeddings,
        llmProvider: new MockLLMProvider(),
      },
      (event, payload) => events.push({ event, payload })
    );

    const citationsEvent = events.find((e) => e.event === "citations");
    const tokenText = events
      .filter((e) => e.event === "token")
      .map((e) => (e.payload as { text: string }).text)
      .join("");

    expect(citationsEvent?.payload).toEqual([]);
    expect(tokenText).toBe(REFUSAL_MESSAGE);
    expect(metrics.retrievalMs).toBeGreaterThanOrEqual(0);
  });

  it("returns valid database-backed citations matching retrieved chunks", async () => {
    const events: Array<{ event: string; payload: unknown }> = [];

    await answerQuestionStream(
      "What is the refund window for a connection activated today?",
      {
        embeddingProvider: mockEmbeddings,
        llmProvider: new MockLLMProvider(),
      },
      (event, payload) => events.push({ event, payload })
    );

    const citations = events.find((e) => e.event === "citations")?.payload as Citation[];
    expect(citations.length).toBeGreaterThan(0);
    expect(citations[0].id).toBe("S1");
    expect(citations[0].documentName).toBe("refund-policy-2026.md");
    expect(citations[0].chunkId).toBeTruthy();
    expect(citations[0].text).toContain("30 days");

    const dbChunk = await pool.query("SELECT id FROM document_chunks WHERE id = $1", [
      citations[0].chunkId,
    ]);
    expect(dbChunk.rowCount).toBe(1);
  });

  it("propagates LLM provider failure cleanly without hanging", async () => {
    const events: Array<{ event: string; payload: unknown }> = [];

    await expect(
      answerQuestionStream(
        "What is the refund window?",
        {
          embeddingProvider: mockEmbeddings,
          llmProvider: new MockLLMProvider({
            shouldFail: true,
            errorMessage: "429 Rate limit exceeded",
          }),
        },
        (event, payload) => events.push({ event, payload })
      )
    ).rejects.toThrow("429 Rate limit exceeded");
  });
});
