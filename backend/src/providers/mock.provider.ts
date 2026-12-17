import { env } from "../config/env";
import { REFUSAL_MESSAGE } from "../services/answer.service";
import { EmbeddingProvider, LLMProvider, StreamChunk } from "./llm.provider";

const STOP_WORDS = new Set([
  "the", "is", "are", "was", "were", "a", "an", "and", "or", "of", "to", "in",
  "for", "on", "with", "at", "by", "from", "what", "which", "how", "do", "does",
  "you", "my", "me", "i", "it", "this", "that", "after", "within", "has", "have",
]);

const HINGLISH_MAP: Record<string, string[]> = {
  din: ["days", "24", "hours"],
  band: ["down", "outage", "repaired"],
  mera: ["home"],
  kitna: ["credit", "rental"],
  milega: ["credit", "receive", "rental"],
  docket: ["docket", "fault"],
};

function tokenize(text: string): string[] {
  const raw = text
    .toLowerCase()
    .replace(/[^\w\s-]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));

  const expanded: string[] = [];
  for (const token of raw) {
    expanded.push(token);
    const mapped = HINGLISH_MAP[token];
    if (mapped) {
      expanded.push(...mapped);
    }
  }
  return expanded;
}

function hashToken(token: string, dims: number): number {
  let hash = 2166136261;
  for (let i = 0; i < token.length; i++) {
    hash ^= token.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash) % dims;
}

/**
 * Deterministic bag-of-words hashed embedding provider for offline tests & evaluation.
 * Produces L2-normalized vectors so pgvector cosine similarity works without a live API.
 */
export class MockEmbeddingProvider implements EmbeddingProvider {
  constructor(private readonly dimensions: number = env.EMBEDDING_DIMENSIONS) {}

  private vectorize(text: string): number[] {
    const vec = new Array<number>(this.dimensions).fill(0);
    const tokens = tokenize(text);
    if (tokens.length === 0) {
      vec[0] = 1;
      return vec;
    }

    for (const token of tokens) {
      const idx = hashToken(token, this.dimensions);
      vec[idx] += 1;
    }

    const norm = Math.sqrt(vec.reduce((sum, v) => sum + v * v, 0)) || 1;
    return vec.map((v) => v / norm);
  }

  async embedDocument(text: string): Promise<number[]> {
    return this.vectorize(text);
  }

  async embedQuery(text: string): Promise<number[]> {
    return this.vectorize(text);
  }
}

/**
 * Deterministic streaming LLM provider for offline tests & evaluation.
 */
export class MockLLMProvider implements LLMProvider {
  constructor(
    private readonly options?: { shouldFail?: boolean; errorMessage?: string }
  ) {}

  async *streamAnswer(
    _systemInstruction: string,
    userPrompt: string,
    signal?: AbortSignal
  ): AsyncIterable<StreamChunk> {
    if (signal?.aborted) {
      throw new Error("Request aborted");
    }
    if (this.options?.shouldFail) {
      throw new Error(this.options.errorMessage ?? "Simulated LLM provider failure");
    }

    const qMatch = userPrompt.match(/QUESTION:\n([\s\S]*?)\n\nREFERENCE PASSAGES:/);
    const question = (qMatch?.[1] ?? "").toLowerCase();

    const passages = Array.from(
      userPrompt.matchAll(/\[(S\d+)\] Document: ([^\n]+)\n"""\n([\s\S]*?)\n"""/g)
    ).map((m) => ({ id: m[1], doc: m[2], text: m[3] }));

    let answer = REFUSAL_MESSAGE;

    const findByDoc = (name: string) =>
      passages.find((p) => p.doc.toLowerCase() === name.toLowerCase());

    if (question.includes("refund")) {
      const p2026 = findByDoc("refund-policy-2026.md");
      if (p2026) {
        answer = `Under the 2026 refund policy, customers may cancel a new connection and request a refund within 30 days of activation [${p2026.id}].`;
      }
    } else if (question.includes("plus")) {
      const pPlans = findByDoc("plans.md");
      if (pPlans) {
        answer = `The Plus plan costs Rs 799 per month [${pPlans.id}].`;
      }
    } else if (question.includes("static ip")) {
      const pPlans = findByDoc("plans.md");
      if (pPlans) {
        answer = `The Max plan includes a static IP [${pPlans.id}].`;
      }
    } else if (question.includes("e-417") || question.includes("red light")) {
      const pRouter = findByDoc("router-error-codes.md");
      if (pRouter) {
        answer = `E-417 indicates no signal on the fibre line with a solid red light. Check that the fibre cable is firmly connected, and raise a fault docket if the light stays red after 5 minutes [${pRouter.id}].`;
      }
    } else if (
      question.includes("credit") ||
      question.includes("3 din") ||
      question.includes("3 days")
    ) {
      const pSla = findByDoc("service-levels.md");
      if (pSla) {
        answer = `Home connections have a 24-hour repair target, so a 3-day (72-hour) outage leaves 48 hours beyond target—entitling you to two days' rental credit [${pSla.id}].`;
      }
    }

    const words = answer.split(" ");
    for (let i = 0; i < words.length; i++) {
      if (signal?.aborted) {
        throw new Error("Request aborted");
      }
      yield { type: "token", text: (i === 0 ? "" : " ") + words[i] };
    }

    yield {
      type: "usage",
      usage: {
        inputTokens: Math.ceil(userPrompt.length / 4),
        outputTokens: words.length,
      },
    };
  }
}
