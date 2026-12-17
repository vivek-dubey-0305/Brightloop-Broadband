export type DocumentStatus = "queued" | "processing" | "ready" | "failed";

export type JobStatus = "pending" | "processing" | "completed" | "failed";

export interface DocumentRecord {
  id: string;
  name: string;
  normalized_name: string;
  version: number;
  content: string;
  status: DocumentStatus;
  error: string | null;
  checksum: string;
  created_at: Date;
  updated_at: Date;
}

export interface DocumentSummary {
  id: string;
  name: string;
  status: DocumentStatus;
  error: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentChunkRecord {
  id: string;
  document_id: string;
  document_version: number;
  chunk_index: number;
  content: string;
  char_start: number;
  char_end: number;
}

export interface DocumentJobRecord {
  id: string;
  document_id: string;
  document_version: number;
  status: JobStatus;
  attempts: number;
  available_at: Date;
  last_error: string | null;
}

export interface RetrievedChunk {
  chunkId: string;
  documentId: string;
  documentName: string;
  documentVersion: number;
  chunkIndex: number;
  content: string;
  charStart: number;
  charEnd: number;
  vectorSimilarity: number;
  lexicalScore: number;
  rrfScore: number;
}

export interface Citation {
  id: string;
  documentName: string;
  chunkId: string;
  text: string;
  charStart: number;
  charEnd: number;
}

export interface QuestionMetrics {
  questionId: string;
  retrievalMs: number;
  ttftMs: number | null;
  totalMs: number;
  inputTokens: number | null;
  outputTokens: number | null;
}
