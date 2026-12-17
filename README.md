# Brightloop Broadband — Support Knowledge Base AI

An internal RAG-based Knowledge Base and Question Answering application for Brightloop Broadband's customer-support team. Support agents upload `.md`/`.txt` policy documents, monitor asynchronous processing, and ask questions with streamed answers, clickable source-passage citations, and strict refusal when evidence is absent.

## Architecture

```text
React + Vite (Nginx :3000) ──► Express API (:4000) ──► PostgreSQL + pgvector (:5432)
       │                             │                            ▲
       │ fetch + SSE                 │ enqueue job                │ poll FOR UPDATE SKIP LOCKED
       └─────────────────────────────┴──► Background Worker ──────┘
                                                 │
                                                 ▼
                                            Gemini API
                             (gemini-embedding-001 + gemini-3.5-flash-lite)
```

- **Frontend (`frontend/`)**: React 19, Vite, TypeScript, Tailwind CSS, TanStack Query, React Router, `fetch()` + `eventsource-parser`, `react-markdown`.
- **Backend (`backend/`)**: Node.js, Express, TypeScript, Zod, Multer, `pg` (`pgvector` + `tsvector`), `@google/genai`, Vitest + Supertest.
- **Database**: PostgreSQL 16 with `pgvector` (`VECTOR(768)` + HNSW index) and generated `TSVECTOR` (GIN index).

## Quick Start (Docker Compose)

1. Copy the environment template and add your Gemini API key:
   ```bash
   cp .env.example .env
   ```
2. Start the full stack (PostgreSQL, migrations, API, worker, and frontend):
   ```bash
   docker compose up --build
   ```
3. Open **http://localhost:3000** (API health check: **http://localhost:4000/health**).

## Local Development

```bash
docker compose up -d db --wait
cd backend && npm install && npm run migrate && npm run dev
# In a second terminal:
cd backend && npm run worker
# In a third terminal:
cd frontend && npm install && npm run dev
```

## Database & Retrieval Design

- **Tables (`001_init.sql`)**:
  - `documents`: Stores file content, `normalized_name UNIQUE`, `version`, `status` (`queued | processing | ready | failed`), `error`, and `checksum`.
  - `document_chunks`: Stores paragraph-aligned chunks (`char_start`, `char_end`), `VECTOR(768)` embeddings, and a `GENERATED ALWAYS AS (to_tsvector('english', content)) STORED` column with `ON DELETE CASCADE`.
  - `document_jobs`: PostgreSQL-backed background queue claimed via `FOR UPDATE SKIP LOCKED`.
- **Version & Deletion Safety**: Re-uploading an existing filename transactionally increments `version`, deletes old chunks, and queues a new job. The worker verifies `document_version` before and after embedding; retrieval filters `d.status = 'ready' AND c.document_version = d.version`.
- **Optional Stretch — Hybrid Retrieval (RRF)**: Combines `pgvector` cosine similarity and PostgreSQL full-text search (with lightweight Hinglish term expansion) using Reciprocal Rank Fusion (`1 / (60 + rank)`).
- **Refusal & Resilience**: Queries below `MIN_VECTOR_SIMILARITY` and `MIN_LEXICAL_SCORE` decline immediately without calling the LLM; Gemini calls use `AbortController` timeouts, bounded `429`/`5xx` retries (`Retry-After`), and never retry after partial tokens stream. Every question logs `retrievalMs`, `ttftMs`, `totalMs`, `inputTokens`, and `outputTokens`.

## Quality Evaluation & Tests (No Live LLM Required)

```bash
cd backend
npm test       # 3 suites, 9 integration/unit tests (Vitest + Supertest + Mock providers)
npm run evaluate  # Runs all 8 assessment questions and writes evaluation-report.json
```

**Evaluation Results (`npm run evaluate`)**:
- Vector-only retrieval: **3 / 8**
- Hybrid RRF retrieval (stretch): **8 / 8**
- End-to-end answer / decline accuracy: **8 / 8**

## Trade-offs, Limitations & Next Steps

- **Trade-offs**: Used a PostgreSQL job table instead of Redis/BullMQ to keep deployment minimal (`docker compose up`); used hybrid RRF + evidence-only prompting rather than an external vector DB or LangChain.
- **Known Gaps**: Single-workspace (no auth/multi-tenancy); worker processes jobs sequentially; fixed character-based chunking rather than markdown-AST splitting.
- **Next Steps**: Add multi-tenant organization isolation, semantic/heading-tree chunking for large manuals, and an optional live-LLM evaluation mode alongside the deterministic offline suite.
