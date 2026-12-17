# AI Usage

## Tools Used
- **Antigravity (AI Coding Assistant)**: Architecture planning, step-by-step code generation, debugging, test scaffolding, and documentation drafting.

## Assisted Areas
- Database schema (`001_init.sql`) and idempotent migration runner (`migrate.ts`).
- Backend Express API, Multer validation, and PostgreSQL `FOR UPDATE SKIP LOCKED` worker (`document.worker.ts`).
- `@google/genai` integration (`gemini.provider.ts`), hybrid RRF retrieval (`retrieval.service.ts`), and SSE streaming (`answer.service.ts`, `questions.controller.ts`).
- Offline deterministic mock providers, Vitest + Supertest test suite, and 8-question evaluation script (`evaluate.ts`).
- React + Vite + TypeScript frontend (`DocumentsPage`, `ChatPage`, `CitationDrawer`, `fetch` + `eventsource-parser`) and Docker Compose configuration.

## Human Verification
- Reviewed all generated files phase-by-phase and aligned HTTP client choice (`fetch` across both REST and SSE).
- Verified PostgreSQL `pgvector` migrations, `/health` endpoint, document upload/replace/delete lifecycle, and live Gemini streaming against all sample Brightloop Broadband documents.
- Ran `npm test` (9/9 passing), `npm run evaluate` (8/8 passing), and full `docker compose up --build` verification.
