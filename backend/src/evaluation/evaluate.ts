import fs from "node:fs";
import path from "node:path";
import { runMigrations } from "../db/migrate";
import { pool } from "../db/pool";
import { Citation } from "../models/types";
import { MockEmbeddingProvider, MockLLMProvider } from "../providers/mock.provider";
import { answerQuestionStream, REFUSAL_MESSAGE } from "../services/answer.service";
import { ingestUploadedDocument } from "../services/document.service";
import { retrieveRelevantChunks } from "../services/retrieval.service";
import { processNextJob } from "../workers/document.worker";
import questions from "./questions.json";

interface EvalQuestion {
  id: number;
  question: string;
  expectedDocuments: string[];
  expectedKeywords: string[];
  shouldAnswer: boolean;
}

const SAMPLE_DOCS_DIR = path.resolve(__dirname, "../../../sample-docs");
const REPORT_PATH = path.resolve(__dirname, "evaluation-report.json");

async function seedSampleDocuments(embeddingProvider: MockEmbeddingProvider): Promise<void> {
  await pool.query("TRUNCATE documents CASCADE");

  const files = fs
    .readdirSync(SAMPLE_DOCS_DIR)
    .filter((f) => f.endsWith(".md") || f.endsWith(".txt"))
    .sort();

  for (const file of files) {
    const buffer = fs.readFileSync(path.join(SAMPLE_DOCS_DIR, file));
    await ingestUploadedDocument(file, buffer);
    await processNextJob(embeddingProvider);
  }
}

async function runEvaluation() {
  await runMigrations();

  const mockEmbeddings = new MockEmbeddingProvider();
  const mockLLM = new MockLLMProvider();

  await seedSampleDocuments(mockEmbeddings);

  const results = [];
  let vectorRetrievalPasses = 0;
  let hybridRetrievalPasses = 0;
  let overallPasses = 0;

  console.log("\n=== Brightloop Broadband RAG Quality Evaluation (Offline Deterministic) ===\n");

  for (const item of questions as EvalQuestion[]) {
    const vectorOnly = await retrieveRelevantChunks(item.question, mockEmbeddings, {
      mode: "vector",
    });
    const hybrid = await retrieveRelevantChunks(item.question, mockEmbeddings, {
      mode: "hybrid",
    });

    const vectorDocs = vectorOnly.chunks.map((c) => c.documentName);
    const hybridDocs = hybrid.chunks.map((c) => c.documentName);

    const vectorRetrievalPass = item.shouldAnswer
      ? item.expectedDocuments.some((d) => vectorDocs.includes(d))
      : !vectorOnly.sufficientEvidence;

    const hybridRetrievalPass = item.shouldAnswer
      ? item.expectedDocuments.some((d) => hybridDocs.includes(d))
      : !hybrid.sufficientEvidence;

    if (vectorRetrievalPass) vectorRetrievalPasses++;
    if (hybridRetrievalPass) hybridRetrievalPasses++;

    const streamedTokens: string[] = [];
    let citations: Citation[] = [];

    await answerQuestionStream(
      item.question,
      { embeddingProvider: mockEmbeddings, llmProvider: mockLLM },
      (event, payload) => {
        if (event === "citations") {
          citations = payload as Citation[];
        } else if (event === "token") {
          streamedTokens.push((payload as { text: string }).text);
        }
      }
    );

    const answerText = streamedTokens.join("");
    const actuallyAnswered =
      citations.length > 0 && !answerText.includes(REFUSAL_MESSAGE);

    const decisionPass = actuallyAnswered === item.shouldAnswer;
    const keywordsPass =
      !item.shouldAnswer ||
      item.expectedKeywords.every((kw) =>
        answerText.toLowerCase().includes(kw.toLowerCase())
      );

    const pass = hybridRetrievalPass && decisionPass && keywordsPass;
    if (pass) overallPasses++;

    const reportItem = {
      id: item.id,
      question: item.question,
      expectedDocuments: item.expectedDocuments,
      vectorRetrievedTopDoc: vectorDocs[0] ?? null,
      hybridRetrievedTopDoc: hybridDocs[0] ?? null,
      vectorRetrievalPass,
      hybridRetrievalPass,
      expectedDecision: item.shouldAnswer ? "ANSWER" : "DECLINE",
      actualDecision: actuallyAnswered ? "ANSWER" : "DECLINE",
      decisionPass,
      keywordsPass,
      pass,
    };
    results.push(reportItem);

    console.log(
      `QUESTION ${item.id}: ${item.question}\n` +
        `  Expected doc: ${item.expectedDocuments.join(", ") || "NONE"}\n` +
        `  Retrieved (vector-only): ${vectorDocs[0] ?? "NONE"} [${vectorRetrievalPass ? "PASS" : "FAIL"}]\n` +
        `  Retrieved (hybrid RRF):  ${hybridDocs[0] ?? "NONE"} [${hybridRetrievalPass ? "PASS" : "FAIL"}]\n` +
        `  Expected decision: ${reportItem.expectedDecision} | Actual: ${reportItem.actualDecision} [${decisionPass ? "PASS" : "FAIL"}]\n` +
        `  Overall: ${pass ? "PASS" : "FAIL"}\n`
    );
  }

  const summary = {
    totalQuestions: questions.length,
    vectorOnlyRetrievalPassed: vectorRetrievalPasses,
    hybridRetrievalPassed: hybridRetrievalPasses,
    overallPassed: overallPasses,
    generatedAt: new Date().toISOString(),
    results,
  };

  fs.writeFileSync(REPORT_PATH, JSON.stringify(summary, null, 2));
  console.log(
    `Summary: Vector-only retrieval ${vectorRetrievalPasses}/${questions.length} | ` +
      `Hybrid RRF retrieval ${hybridRetrievalPasses}/${questions.length} | ` +
      `Overall ${overallPasses}/${questions.length}`
  );
  console.log(`Report written to ${REPORT_PATH}`);

  await pool.end();
  process.exit(overallPasses === questions.length ? 0 : 1);
}

runEvaluation().catch(async (err) => {
  console.error("Evaluation failed:", err);
  await pool.end();
  process.exit(1);
});
