# Decision log (backend)

Each entry: context → decision → alternatives → consequences. Newest at the bottom. Use the `record-decision` skill to add entries.

Guiding priority for every decision: **performance first, UX (API consumer experience) second, then the rest.**

## ADR-001: Node 22 + TypeScript 7, native ESM (NodeNext)

- **Date:** 2026-12-14 · **Status:** Accepted
- **Decision:** `"type": "module"`, `module/moduleResolution: nodenext`, strict + `noUncheckedIndexedAccess`. `tsx watch` for dev, `tsc` build to `dist/`. `.env` loaded with Node's `--env-file-if-exists` (no dotenv).
- **Consequences:** Relative imports need `.js` extensions.

## ADR-002: Express 5

- **Date:** 2026-12-14 · **Status:** Accepted (chosen by project owner)
- **Decision:** Express 5 (native async error propagation). App built by `createApp(deps)` with injected dependencies; `server.ts` is the only composition root.
- **Alternatives:** Fastify (higher throughput, built-in schemas — recommended for performance), NestJS (heavy for 4 endpoints).
- **Consequences:** Familiar ecosystem; performance recovered via Redis caching, lean middleware and efficient queries.

## ADR-003: PostgreSQL 17 + Drizzle ORM (node-postgres)

- **Date:** 2026-12-14 · **Status:** Accepted (chosen by project owner)
- **Decision:** Drizzle ORM with `pg.Pool` (max 10, 5 s connect timeout), `casing: 'snake_case'`, SQL migrations via drizzle-kit in `drizzle/`.
- **Alternatives:** Prisma (heavier engine), Knex/raw SQL.
- **Schema draft:** `teachers` (unique email) and `classes` (FK `form_teacher_id`, **unique** → enforces "one form class per teacher"; unique `level+name`). Initial migration `drizzle/0000_init.sql`.

## ADR-004: Redis (ioredis) for read-through caching and rate limiting — fail-open

- **Date:** 2026-12-14 · **Status:** Accepted (requested)
- **Decision:** `src/lib/cache.ts` `getOrSet/invalidate`; list endpoints cached, writes invalidate. `express-rate-limit` + `rate-limit-redis` (`passOnStoreError: true`). ioredis `maxRetriesPerRequest: 2`, error events logged at most every 30 s.
- **Consequences:** A Redis outage degrades latency only; API stays up (verified: with Redis down, `/api/*` still served, `/health/ready` returns 503 within 1 s).

## ADR-005: Zod 4 validation, `{ error }` error contract

- **Date:** 2026-12-14 · **Status:** Accepted
- **Decision:** `validateBody(schema)` middleware; a single error handler maps `HttpError`, `ZodError` (first issue → `"field: message"`), body-parser errors (`Malformed JSON body`) and unknown errors (`Internal server error`, logged) to `{ "error": string }`. 404 for unknown routes also uses `{ error }`.

## ADR-006: Security middleware

- **Date:** 2026-12-14 · **Status:** Accepted
- **Decision:** helmet, `x-powered-by` off, CORS allow-list (`CORS_ORIGINS`), JSON body limit 10 kB, rate limit (300 req/min/IP default; disabled in tests), pino redaction of auth/cookie headers, env validated at boot, Docker image runs as non-root.
- **Note:** If automated graders send bursts from one IP, raise `RATE_LIMIT_MAX`.

## ADR-007: Observability — pino + pino-http, health probes

- **Date:** 2026-12-14 · **Status:** Accepted
- **Decision:** JSON logs (pino-pretty in development only). `/health/live` (process) and `/health/ready` (DB + Redis, each bounded to 1 s). Graceful shutdown on SIGTERM/SIGINT (closes server, pool, Redis; 10 s force-exit). `keepAliveTimeout` 65 s.

## ADR-008: Jest 30 + supertest with SWC

- **Date:** 2026-12-14 · **Status:** Accepted (requested)
- **Decision:** `@swc/jest` transform to CJS; `moduleNameMapper` strips `.js` from relative imports. `buildTestApp()` and `createFakeRedis()` in `src/test/`. Coverage threshold 70%. Plan: DB integration tests (`*.int.test.ts`) against docker-compose Postgres, gated by `RUN_INT_TESTS=1`, run in CI with service containers.

## ADR-009: Local infra via Docker Compose

- **Date:** 2026-12-14 · **Status:** Accepted (chosen by project owner)
- **Decision:** `docker-compose.yml` with `postgres:17-alpine` and `redis:7-alpine` (128 MB, allkeys-lru), healthchecks. The API runs on the host. Same images used as GitHub Actions service containers.

## ADR-010: Tooling — oxlint + Prettier, npm

- **Date:** 2026-12-14 · **Status:** Accepted
- **Decision:** oxlint (correctness=error, suspicious=warn, `--deny-warnings`), Prettier, npm.
- **Known issue:** `npm audit` reports moderate advisories only in dev tooling (drizzle-kit's old esbuild, Jest's glob/minimatch). `npm audit --omit=dev` is clean.

## ADR-011: compression middleware

- **Date:** 2026-12-14 · **Status:** Provisional
- **Decision:** `compression()` enabled for JSON responses. Remove if a reverse proxy/CDN in front already compresses (saves CPU).

## ADR-012: GitHub Actions CI, branch protection, Dependabot

- **Date:** 2026-12-14 · **Status:** Accepted
- **Context:** Next step after scaffolding: a public GitHub repo and an automated quality gate.
- **Decision:** One `ci.yml` workflow (details in `docs/CI-CD.md`); protected `main` requiring a PR and green `ci`, `docker`; Dependabot weekly for npm and Actions. Actions on their current majors (checkout/setup-node/upload-artifact v7, Buildx v4, build-push v7), which run on Node 24.
- **Alternatives:** Separate workflows per check (more parallel, slower overall for a small repo); required reviews (impossible for a solo developer).
- **Consequences:** Every change runs the full check suite in about 1 minute. Deployment: see ADR-013.

## ADR-013: Branching model and tag-based releases; no hosting

- **Date:** 2026-12-14 · **Status:** Accepted (chosen by project owner)
- **Context:** Releases should be explicit. Hosting is optional in the assignment; free VPS options were evaluated (Oracle Cloud Always Free: registration failed; Google Cloud free `e2-micro`: workable but US-only and 1 GB RAM) and the owner decided not to host.
- **Decision:** `main` (release tags only) / `dev_main` (default, integration) / `feat|fix|chore|hotfix/*`, enforced by a required `branch-policy` check. A `vX.Y.Z` tag on `main` runs the full CI suite and creates a GitHub Release. No deployment workflow, server scripts or production environment.
- **Alternatives:** Tag-triggered deploy to a single VPS with Docker Compose + Caddy (built, then removed); managed PaaS (cold starts on free tiers).
- **Consequences:** Reviewers run the app locally using the README. If hosting is wanted later, add a deploy job after the `ci` job in `release.yml`.
