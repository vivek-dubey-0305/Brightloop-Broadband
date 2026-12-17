import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { z } from "zod";

// Load .env from either current working directory or project root (one level above backend/)
const candidateEnvPaths = [
  path.resolve(process.cwd(), ".env"),
  path.resolve(process.cwd(), "../.env"),
];

for (const envPath of candidateEnvPaths) {
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath });
    break;
  }
}

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  API_PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),

  GEMINI_API_KEY: z.string().default(""),
  GEMINI_MODEL: z.string().default("gemini-3.5-flash-lite"),
  GEMINI_EMBEDDING_MODEL: z.string().default("gemini-embedding-001"),

  MAX_FILE_SIZE_BYTES: z.coerce.number().int().positive().default(1_000_000),
  CHUNK_MAX_CHARS: z.coerce.number().int().positive().default(1800),
  CHUNK_OVERLAP_CHARS: z.coerce.number().int().nonnegative().default(220),
  EMBEDDING_DIMENSIONS: z.coerce.number().int().positive().default(768),
  RETRIEVAL_TOP_K: z.coerce.number().int().positive().default(4),
  MIN_VECTOR_SIMILARITY: z.coerce.number().min(0).max(1).default(0.48),
  MIN_LEXICAL_SCORE: z.coerce.number().min(0).default(0.06),

  GEMINI_REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(45000),
  GEMINI_MAX_OUTPUT_TOKENS: z.coerce.number().int().positive().default(1200),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid environment configuration:", parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
