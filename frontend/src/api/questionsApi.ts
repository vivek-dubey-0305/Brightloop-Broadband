import { createParser } from "eventsource-parser";
import { Citation, QuestionMetrics } from "../types";

export interface StreamQuestionHandlers {
  onCitations: (citations: Citation[]) => void;
  onToken: (text: string) => void;
  onDone: (payload: {
    inputTokens: number | null;
    outputTokens: number | null;
    declined?: boolean;
    metrics?: QuestionMetrics;
  }) => void;
  onError: (message: string) => void;
}

/**
 * Streams an answer from POST /api/questions using native fetch() + ReadableStream
 * and eventsource-parser (native EventSource only supports GET).
 */
export async function streamQuestion(
  question: string,
  handlers: StreamQuestionHandlers,
  signal?: AbortSignal
): Promise<void> {
  const response = await fetch("/api/questions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question }),
    signal,
  });

  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const body = (await response.json()) as { error?: string };
      if (body?.error) message = body.error;
    } catch {
      // Ignore parse errors
    }
    throw new Error(message);
  }

  if (!response.body) {
    throw new Error("Streaming response body is unavailable.");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();

  const parser = createParser({
    onEvent(event) {
      const eventName = event.event ?? "message";
      if (!event.data) return;

      try {
        const parsed = JSON.parse(event.data);
        if (eventName === "citations") {
          handlers.onCitations(parsed as Citation[]);
        } else if (eventName === "token") {
          handlers.onToken((parsed as { text: string }).text ?? "");
        } else if (eventName === "done") {
          handlers.onDone(parsed);
        } else if (eventName === "error") {
          handlers.onError(
            (parsed as { message?: string }).message ?? "Provider error"
          );
        }
      } catch {
        // Ignore malformed SSE JSON chunk
      }
    },
  });

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    parser.feed(decoder.decode(value, { stream: true }));
  }
  parser.reset();
}
