export interface EmbeddingProvider {
  embedDocument(text: string, signal?: AbortSignal): Promise<number[]>;
  embedQuery(text: string, signal?: AbortSignal): Promise<number[]>;
}

export interface StreamUsage {
  inputTokens: number | null;
  outputTokens: number | null;
}

export type StreamChunk =
  | { type: "token"; text: string }
  | { type: "usage"; usage: StreamUsage };

export interface LLMProvider {
  streamAnswer(
    systemInstruction: string,
    userPrompt: string,
    signal?: AbortSignal
  ): AsyncIterable<StreamChunk>;
}

/**
 * Deterministic zero-vector placeholder used only before Phase 4 wires Gemini embeddings,
 * or in tests that do not test vector similarity.
 */
export class ZeroEmbeddingProvider implements EmbeddingProvider {
  constructor(private readonly dimensions: number) {}

  async embedDocument(_text: string): Promise<number[]> {
    return new Array<number>(this.dimensions).fill(0);
  }

  async embedQuery(_text: string): Promise<number[]> {
    return new Array<number>(this.dimensions).fill(0);
  }
}
