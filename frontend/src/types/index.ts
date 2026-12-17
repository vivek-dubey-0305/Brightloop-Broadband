export type DocumentStatus = "queued" | "processing" | "ready" | "failed";

export interface DocumentItem {
  id: string;
  name: string;
  status: DocumentStatus;
  error: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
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

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations?: Citation[];
  isStreaming?: boolean;
  declined?: boolean;
  error?: string;
  metrics?: QuestionMetrics;
}
