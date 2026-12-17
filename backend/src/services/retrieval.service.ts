import { env } from "../config/env";
import { pool } from "../db/pool";
import { RetrievedChunk } from "../models/types";
import { EmbeddingProvider } from "../providers/llm.provider";

const RRF_K = 60;

export type RetrievalMode = "hybrid" | "vector";

export interface RetrievalResult {
  sufficientEvidence: boolean;
  chunks: RetrievedChunk[];
  topVectorSimilarity: number;
  topLexicalScore: number;
}

const HINGLISH_EXPANSIONS: Record<string, string> = {
  din: "days",
  band: "down outage disconnected",
  mera: "my home",
  kitna: "how much",
  milega: "credit refund",
  karne: "after raising",
  baad: "after beyond",
  kab: "when time",
  kaise: "how",
  kya: "what",
  paisa: "price cost rental",
  rupaye: "rs rental",
};

/**
 * Expands common Romanized Hindi (Hinglish) terms with English equivalents
 * for lexical search without altering the original user question sent to the LLM.
 */
export function expandQueryForLexicalSearch(question: string): string {
  const tokens = question
    .toLowerCase()
    .replace(/[^\w\s-]/g, " ")
    .split(/\s+/)
    .filter(Boolean);

  const extraTerms: string[] = [];
  for (const token of tokens) {
    const mapped = HINGLISH_EXPANSIONS[token];
    if (mapped) {
      extraTerms.push(mapped);
    }
  }

  return extraTerms.length > 0 ? `${question} ${extraTerms.join(" ")}` : question;
}

function toVectorLiteral(values: number[]): string {
  return `[${values.join(",")}]`;
}

/**
 * Retrieves top-K passages from `ready` documents using either hybrid search
 * (pgvector cosine similarity + PostgreSQL full-text search fused via RRF)
 * or vector-only search (used for before/after evaluation comparison).
 */
export async function retrieveRelevantChunks(
  question: string,
  embeddingProvider: EmbeddingProvider,
  options?: { topK?: number; mode?: RetrievalMode; signal?: AbortSignal }
): Promise<RetrievalResult> {
  const topK = options?.topK ?? env.RETRIEVAL_TOP_K;
  const mode = options?.mode ?? "hybrid";
  const candidateLimit = Math.max(topK * 3, 10);

  const queryVector = await embeddingProvider.embedQuery(question, options?.signal);
  const vectorLiteral = toVectorLiteral(queryVector);

  const vectorRows = await pool.query<{
    chunk_id: string;
    document_id: string;
    document_name: string;
    document_version: number;
    chunk_index: number;
    content: string;
    char_start: number;
    char_end: number;
    similarity: number;
  }>(
    `SELECT c.id AS chunk_id,
            c.document_id,
            d.name AS document_name,
            c.document_version,
            c.chunk_index,
            c.content,
            c.char_start,
            c.char_end,
            (1 - (c.embedding <=> $1::vector))::float AS similarity
     FROM document_chunks c
     JOIN documents d ON d.id = c.document_id
     WHERE d.status = 'ready'
       AND c.document_version = d.version
     ORDER BY c.embedding <=> $1::vector ASC
     LIMIT $2`,
    [vectorLiteral, candidateLimit]
  );

  const merged = new Map<string, RetrievedChunk>();

  vectorRows.rows.forEach((row, idx) => {
    const rank = idx + 1;
    merged.set(row.chunk_id, {
      chunkId: row.chunk_id,
      documentId: row.document_id,
      documentName: row.document_name,
      documentVersion: row.document_version,
      chunkIndex: row.chunk_index,
      content: row.content,
      charStart: row.char_start,
      charEnd: row.char_end,
      vectorSimilarity: row.similarity,
      lexicalScore: 0,
      rrfScore: 1 / (RRF_K + rank),
    });
  });

  if (mode === "hybrid") {
    const expandedQuery = expandQueryForLexicalSearch(question);
    // Use OR-joined lexemes so partial keyword matches (e.g. E-417, Plus, Max) score cleanly
    const lexicalTerms = expandedQuery
      .toLowerCase()
      .replace(/[^\w\s-]/g, " ")
      .split(/\s+/)
      .filter((t) => t.length >= 2);

    if (lexicalTerms.length > 0) {
      const orQuery = lexicalTerms.join(" OR ");
      const lexicalRows = await pool.query<{
        chunk_id: string;
        document_id: string;
        document_name: string;
        document_version: number;
        chunk_index: number;
        content: string;
        char_start: number;
        char_end: number;
        lexical_score: number;
      }>(
        `SELECT c.id AS chunk_id,
                c.document_id,
                d.name AS document_name,
                c.document_version,
                c.chunk_index,
                c.content,
                c.char_start,
                c.char_end,
                ts_rank_cd(c.search_vector, websearch_to_tsquery('english', $1))::float AS lexical_score
         FROM document_chunks c
         JOIN documents d ON d.id = c.document_id
         WHERE d.status = 'ready'
           AND c.document_version = d.version
           AND c.search_vector @@ websearch_to_tsquery('english', $1)
         ORDER BY lexical_score DESC
         LIMIT $2`,
        [orQuery, candidateLimit]
      );

      lexicalRows.rows.forEach((row, idx) => {
        const rank = idx + 1;
        const rrfBoost = 1 / (RRF_K + rank);
        const existing = merged.get(row.chunk_id);
        if (existing) {
          existing.lexicalScore = row.lexical_score;
          existing.rrfScore += rrfBoost;
        } else {
          merged.set(row.chunk_id, {
            chunkId: row.chunk_id,
            documentId: row.document_id,
            documentName: row.document_name,
            documentVersion: row.document_version,
            chunkIndex: row.chunk_index,
            content: row.content,
            charStart: row.char_start,
            charEnd: row.char_end,
            vectorSimilarity: 0,
            lexicalScore: row.lexical_score,
            rrfScore: rrfBoost,
          });
        }
      });
    }
  }

  const ranked = Array.from(merged.values())
    .sort((a, b) => {
      if (mode === "vector") {
        return b.vectorSimilarity - a.vectorSimilarity;
      }
      return b.rrfScore - a.rrfScore;
    })
    .slice(0, topK);

  const topVectorSimilarity = ranked.reduce(
    (max, c) => Math.max(max, c.vectorSimilarity),
    0
  );
  const topLexicalScore = ranked.reduce(
    (max, c) => Math.max(max, c.lexicalScore),
    0
  );

  const sufficientEvidence =
    ranked.length > 0 &&
    (topVectorSimilarity >= env.MIN_VECTOR_SIMILARITY ||
      topLexicalScore >= env.MIN_LEXICAL_SCORE);

  return {
    sufficientEvidence,
    chunks: sufficientEvidence ? ranked : [],
    topVectorSimilarity,
    topLexicalScore,
  };
}
