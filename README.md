# Incident Log Analyzer

AI-powered SRE & DevOps incident investigation platform with an automated deterministic S1–S6 log preprocessing pipeline, Google Gemini root-cause analysis, interactive collapsible timeline, reproducible planted-root-cause benchmarks, `better-sqlite3` history, and JSON/PDF/TXT exports.

## Verified Benchmark Results (Real Runs)

> **Cut input tokens by 86.4% on average across the S1–S6 pipeline while correctly identifying the root cause in 3 of 3 test incidents.**

| Scenario | Raw Lines | Original Tokens | Compressed Tokens | Token Reduction | Preprocessing | AI Root Cause Match |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| TEST 1: DB Connection Pool Exhaustion | 236 | 15,446 | 1,958 | **87.32%** | 19.11 ms | **SUCCESS** (100% concepts, 88% conf) |
| TEST 2: Upstream Network Timeout | 211 | 19,475 | 1,941 | **90.03%** | 21.16 ms | **SUCCESS** (100% concepts, 88% conf) |
| TEST 3: Slow DB Queries & Missing Index | 182 | 12,233 | 2,211 | **81.93%** | 12.05 ms | **SUCCESS** (100% concepts, 95% conf) |

*Token counts above were measured via the Gemini `countTokens` API (`gemini-4-hydrogen`).*

## Architecture

- **Frontend (`src/`)**: React 19, TypeScript, Tailwind CSS v4, Lucide icons, Recharts, jsPDF. Built into `dist/` and served statically by Express in production.
- **Backend (`server.ts`, `server/`)**: Express, Zod validation, `better-sqlite3` persistence (`data/incidents.db`), `multer` temp upload handling, and `@google/genai` server-side analysis.
- **Deterministic Preprocessing Pipeline (`server/pipeline/`)**:
  - `s1_validate.ts` (**S1 Validate**): Enforces configurable size limits (`MAX_UPLOAD_MB`, default 10 MB), `.log`/`.txt`/`.json` extensions, non-empty checks, and binary null-byte rejection without echoing raw log content.
  - `s2_parse.ts` (**S2 Parse**): Line-by-line auto-detection for Nginx combined access & error logs, Python logging & multi-line tracebacks (preserving innermost 3 frames), PostgreSQL/MySQL logs, JSON-lines, syslog, and generic ISO timestamps, with date inheritance, UTC assumption tracking, and `UNKNOWN`/continuation fallback.
  - `s3_timeWindow.ts` (**S3 Time-Window Filter**): Filters entries (`15m`, `1h`, `6h`, `24h`, `all`, `custom`) relative to the latest timestamp in the log payload and reports excluded counts.
  - `s4_normalize.ts` (**S4 Normalize**): Ordered regex templating (`<UUID>`, `<HEX>`, `<IP>`, `<EMAIL>`, `<ID>`, `<PORT>`, `<TS>`, `<N>`) while preserving HTTP status codes and extracting variable stats (hosts/upstreams, status histogram, duration percentiles).
  - `s5_group.ts` (**S5 Group**): SHA-1 fingerprinting + near-duplicate merging via Jaccard token similarity ($\ge 0.85$ within the same component), aggregating per-group variable statistics.
  - `s6_compress` (`index.ts`): Ranks Top-N patterns, builds compact structured prompts, and records per-stage `{ durationMs, inCount, outCount }` metrics.
- **Tests (`test/pipeline.test.ts`)**: Standalone unit tests covering S1–S6 stages (no mocks imported in production code).

## Environment Variables

Configure via `.env` or AI Studio **Settings > Secrets**:

- `GEMINI_API_KEY`: Server-side Google Gemini API key (never sent to the browser).
- `GEMINI_MODEL`: Flash-class model alias (default: `gemini-4-hydrogen`), verified at startup.
- `MAX_UPLOAD_MB`: Maximum upload/payload size in MB (default: `10`).
- `PORT`: HTTP port (default: `3000`).

## Running & Deployment

```bash
npm install        # Install dependencies
npm test           # Run S1-S6 preprocessing unit tests
npm run lint       # TypeScript typecheck
npm run build      # Build frontend into dist/
npm start          # Run production Express server (serves dist/ + /api/*)
npm run dev        # Run Express + Vite dev middleware on port 3000
```

Docker deployment is supported via the included `Dockerfile`:

```bash
docker build -t incident-log-analyzer .
docker run -p 3000:3000 -e GEMINI_API_KEY=your_key incident-log-analyzer
```
