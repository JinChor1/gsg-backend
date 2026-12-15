# GSG Backend — School Admin API (Node.js)

REST API for administrators to manage **teachers** and **classes**. The exact contract is in `docs/REQUIREMENTS.md` (from the GSG take-home PDF). **Automated test tools will hit this API — match paths, status codes and JSON shapes exactly.** Frontend lives in the sibling repo `gsg-frontend`.

## Priorities (in order)

1. **Performance** — low latency, few queries, cache reads in Redis, lean middleware.
2. **UX** (API consumer experience) — precise status codes, meaningful `{ "error": "..." }` messages.
3. Everything else — readability, secure coding, modularity/testability (all assessed).

## Stack

Node 22 · TypeScript 7 (strict, NodeNext ESM) · Express 5 · PostgreSQL 17 + Drizzle ORM (node-postgres pool) · Redis 7 (ioredis) · Zod 4 · pino/pino-http · helmet · cors · express-rate-limit (Redis store) · Jest 30 (SWC) + supertest · oxlint · Prettier · Docker Compose (local Postgres + Redis, or the full stack incl. the API).

## Commands

```
npm run db:up          # docker compose: only postgres :5432, redis :6379 (for npm run dev)
npm run docker:up      # full stack in Docker: postgres + redis + api (migrates on start)
npm run db:migrate     # apply drizzle/ migrations
npm run db:generate    # create a migration after editing src/db/schema.ts
npm run dev            # tsx watch, http://localhost:3000 (reads .env)
npm run build && npm start
npm run typecheck      # includes tests
npm run lint           # oxlint, warnings fail
npm test               # jest; test:watch, test:coverage (70% threshold)
```

Before declaring work done: `npm run typecheck && npm run lint && npm test && npm run build`.

## Layout

```
src/
  server.ts           composition root: env, logger, db, redis, listen, graceful shutdown
  app.ts              createApp(deps) — middleware, routers, error handler (no globals → testable)
  config/env.ts       Zod-validated env (process exits on invalid config)
  db/                 schema.ts (Drizzle tables), client.ts (pool)
  lib/                logger, redis, cache (read-through, fail-open), http-error
  middleware/         error-handler (→ { error }), validate (Zod body)
  modules/<name>/     <name>.schema.ts · <name>.repository.ts · <name>.service.ts · <name>.routes.ts · *.test.ts
  test/               buildTestApp, fake redis
drizzle/              generated SQL migrations (commit them; never edit applied ones)
```

Imports use explicit `.js` extensions (NodeNext).

## Rules

- **Layering**: routes (HTTP only) → service (business rules, cache) → repository (Drizzle queries). Pass dependencies via factory functions (`teachersRouter(deps)`), never import singletons.
- **Errors**: throw `HttpError` (400/404/409…) or let Zod throw; the error handler always responds `{ "error": "<message>" }`. Never leak stack traces or SQL. Map PG unique violations (`23505`) to 409 with a human message.
- **Validation**: every body validated with Zod (`validateBody`). Trim strings; lower-case emails.
- **Business rule**: a teacher can be form teacher of only one class — enforced by DB unique index _and_ a friendly service check.
- **Performance**: select only needed columns; one query with a join instead of N+1; list endpoints cached in Redis via `cache.getOrSet` and invalidated on writes; keep `DB_POOL_MAX` small; no sync/CPU-heavy work in handlers.
- **Security**: parameterised queries only (Drizzle), `helmet`, CORS allow-list, 10 kB JSON limit, rate limit (fail-open), no secrets in logs/code; `.env` is git-ignored.
- **Response shapes** must equal the spec (e.g. `GET /api/classes` → `{ data: [{ level, name, formTeacher: { name } }] }`). Don't add fields without updating `docs/REQUIREMENTS.md` assumptions.
- Ask before adding a dependency. Record notable decisions in `docs/DECISIONS.md` (`record-decision` skill). Update the Postman collection in `docs/postman/` when endpoints change.

## Git workflow

- Never commit to `main` or `dev_main` directly. Branch from `dev_main` as `feat/…`, `fix/…` or `chore/…` (lowercase kebab-case) and open a PR into `dev_main`; squash-merge.
- `hotfix/…` branches start from `main`, PR into `main`, then back-merge `main` → `dev_main`.
- Releases: PR `dev_main` → `main` with a merge commit, then tag `vX.Y.Z` on `main` — the tag runs CI and creates a GitHub Release (no hosting). Only tag when the user asks. Details: `docs/CI-CD.md`.

## Agents & skills

Agents in `.claude/agents/`: code-reviewer, express-api-specialist, unit-test-writer, database-specialist, security-reviewer, performance-optimizer.
Skills in `.claude/skills/`: new-endpoint, db-migration, write-tests, api-contract-check, cache-strategy, record-decision.
