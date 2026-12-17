import { GoogleGenAI } from "@google/genai";
import { env } from "../config/env";
import { EmbeddingProvider, LLMProvider, StreamChunk } from "./llm.provider";

const MAX_ATTEMPTS = 3;
const BASE_BACKOFF_MS = 500;
const MAX_BACKOFF_MS = 4000;

interface ErrorWithStatus {
  status?: number;
  code?: number;
  message?: string;
  headers?: { get?: (name: string) => string | null } | Record<string, string>;
}

function getHttpStatus(err: unknown): number | undefined {
  if (typeof err !== "object" || err === null) return undefined;
  const e = err as ErrorWithStatus;
  if (typeof e.status === "number") return e.status;
  if (typeof e.code === "number") return e.code;
  return undefined;
}

function isTransientError(err: unknown): boolean {
  const status = getHttpStatus(err);
  if (status === 429 || (status !== undefined && status >= 500 && status < 600)) {
    return true;
  }
  if (err instanceof Error) {
    const msg = err.message.toLowerCase();
    return (
      msg.includes("429") ||
      msg.includes("rate limit") ||
      msg.includes("resource_exhausted") ||
      msg.includes("unavailable") ||
      msg.includes("503") ||
      msg.includes("500") ||
      msg.includes("econnreset") ||
      msg.includes("etimedout")
    );
  }
  return false;
}

function parseRetryAfterMs(err: unknown): number | null {
  if (typeof err !== "object" || err === null) return null;
  const headers = (err as ErrorWithStatus).headers;
  if (!headers) return null;

  const raw =
    typeof (headers as { get?: (k: string) => string | null }).get === "function"
      ? (headers as { get: (k: string) => string | null }).get("retry-after")
      : (headers as Record<string, string>)["retry-after"];

  if (!raw) return null;
  const seconds = Number(raw);
  if (!Number.isNaN(seconds) && seconds >= 0) {
    return Math.min(seconds * 1000, MAX_BACKOFF_MS);
  }
  return null;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error("Request aborted"));
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(new Error("Request aborted"));
      },
      { once: true }
    );
  });
}

function createTimeoutController(externalSignal?: AbortSignal): {
  controller: AbortController;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(new Error("Gemini request timed out")),
    env.GEMINI_REQUEST_TIMEOUT_MS
  );

  const onExternalAbort = () => controller.abort(externalSignal?.reason);
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  return {
    controller,
    cleanup: () => {
      clearTimeout(timeout);
      externalSignal?.removeEventListener("abort", onExternalAbort);
    },
  };
}

export class GeminiProvider implements EmbeddingProvider, LLMProvider {
  private client: GoogleGenAI | null = null;

  private getClient(): GoogleGenAI {
    if (!env.GEMINI_API_KEY) {
      throw new Error("GEMINI_API_KEY is not configured.");
    }
    if (!this.client) {
      this.client = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
    }
    return this.client;
  }

  private async withRetry<T>(
    operation: (signal: AbortSignal) => Promise<T>,
    externalSignal?: AbortSignal
  ): Promise<T> {
    let lastErr: unknown;

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      if (externalSignal?.aborted) {
        throw new Error("Request aborted");
      }

      const { controller, cleanup } = createTimeoutController(externalSignal);
      try {
        return await operation(controller.signal);
      } catch (err) {
        lastErr = err;
        if (externalSignal?.aborted || !isTransientError(err) || attempt === MAX_ATTEMPTS) {
          throw err;
        }
        const retryAfter = parseRetryAfterMs(err);
        const backoff = Math.min(BASE_BACKOFF_MS * 2 ** (attempt - 1), MAX_BACKOFF_MS);
        await sleep(retryAfter ?? backoff, externalSignal);
      } finally {
        cleanup();
      }
    }

    throw lastErr;
  }

  async embedDocument(text: string, signal?: AbortSignal): Promise<number[]> {
    return this.embed(text, "RETRIEVAL_DOCUMENT", signal);
  }

  async embedQuery(text: string, signal?: AbortSignal): Promise<number[]> {
    return this.embed(text, "RETRIEVAL_QUERY", signal);
  }

  private async embed(
    text: string,
    taskType: "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY",
    signal?: AbortSignal
  ): Promise<number[]> {
    const ai = this.getClient();
    const response = await this.withRetry(
      (abortSignal) =>
        ai.models.embedContent({
          model: env.GEMINI_EMBEDDING_MODEL,
          contents: text,
          config: {
            taskType,
            outputDimensionality: env.EMBEDDING_DIMENSIONS,
            abortSignal,
          },
        }),
      signal
    );

    const values = response.embeddings?.[0]?.values;
    if (!values || values.length === 0) {
      throw new Error("Gemini returned an empty embedding vector.");
    }
    return values;
  }

  async *streamAnswer(
    systemInstruction: string,
    userPrompt: string,
    signal?: AbortSignal
  ): AsyncIterable<StreamChunk> {
    const ai = this.getClient();
    let yieldedAnyToken = false;

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      if (signal?.aborted) {
        throw new Error("Request aborted");
      }

      const { controller, cleanup } = createTimeoutController(signal);
      let inputTokens: number | null = null;
      let outputTokens: number | null = null;

      try {
        const stream = await ai.models.generateContentStream({
          model: env.GEMINI_MODEL,
          contents: userPrompt,
          config: {
            systemInstruction,
            maxOutputTokens: env.GEMINI_MAX_OUTPUT_TOKENS,
            temperature: 0.1,
            abortSignal: controller.signal,
          },
        });

        for await (const chunk of stream) {
          if (chunk.text) {
            yieldedAnyToken = true;
            yield { type: "token", text: chunk.text };
          }
          if (chunk.usageMetadata) {
            inputTokens = chunk.usageMetadata.promptTokenCount ?? inputTokens;
            outputTokens = chunk.usageMetadata.candidatesTokenCount ?? outputTokens;
          }
        }

        yield {
          type: "usage",
          usage: { inputTokens, outputTokens },
        };
        return;
      } catch (err) {
        // Never retry after partial output has already been streamed to the client
        if (
          yieldedAnyToken ||
          signal?.aborted ||
          !isTransientError(err) ||
          attempt === MAX_ATTEMPTS
        ) {
          throw err;
        }
        const retryAfter = parseRetryAfterMs(err);
        const backoff = Math.min(BASE_BACKOFF_MS * 2 ** (attempt - 1), MAX_BACKOFF_MS);
        await sleep(retryAfter ?? backoff, signal);
      } finally {
        cleanup();
      }
    }
  }
}
