# Setup log (backend)

How this repo was initialised (2026-12-14), so it can be reproduced or audited.

```bash
npm init -y && npm pkg set type=module private=true version=0.0.0 engines.node=">=22"

# runtime
npm i express drizzle-orm pg ioredis zod helmet cors compression pino pino-http express-rate-limit rate-limit-redis
# dev
npm i -D typescript tsx @types/node @types/express @types/pg @types/cors @types/compression \
  drizzle-kit jest @types/jest @swc/core @swc/jest supertest @types/supertest oxlint prettier pino-pretty

npx drizzle-kit generate --name init   # -> drizzle/0000_init.sql
```

Files added by hand: `tsconfig.json` (build), `tsconfig.test.json` (typecheck incl. tests), `jest.config.js`, `.oxlintrc.json`, `.prettierrc.json`, `drizzle.config.ts`, `docker-compose.yml`, `Dockerfile`, `.dockerignore`, `.env.example`, `.claude/`.

## Local development

Prereqs: Node ≥ 22, Docker Desktop.

```bash
cp .env.example .env
npm ci
npm run db:up        # postgres + redis only (full stack: npm run docker:up, see README)
npm run db:migrate
npm run dev          # http://localhost:3000
```

Check: `curl localhost:3000/health/ready` → `{"status":"ok","db":true,"redis":true}`.

## Scripts

| Script                                                      | Purpose                                                      |
| ----------------------------------------------------------- | ------------------------------------------------------------ |
| `dev`                                                       | tsx watch with `.env`                                        |
| `build` / `start`                                           | compile to `dist/`, run compiled server                      |
| `typecheck`                                                 | `tsc` over src + tests                                       |
| `lint`                                                      | oxlint, warnings fail                                        |
| `format` / `format:check`                                   | Prettier                                                     |
| `test` / `test:watch` / `test:coverage`                     | Jest (coverage ≥ 70%)                                        |
| `db:up` / `db:down`                                         | docker compose (postgres + redis only)                       |
| `docker:up` / `docker:down` / `docker:logs` / `docker:seed` | full stack in Docker Compose                                 |
| `docs:openapi` / `docs:openapi:check`                       | regenerate / verify `docs/openapi.json` from the Zod schemas |
| `db:migrate:prod`                                           | migrations with drizzle-orm (no drizzle-kit), from `dist/`   |
| `db:generate` / `db:migrate` / `db:studio`                  | drizzle-kit                                                  |
| `db:seed` (`-- --reset`)                                    | PDF sample data; adds missing rows only                      |
| `test:postman`                                              | newman runs the Postman collection                           |

## Environment variables

See `.env.example`; validated by `src/config/env.ts` (server refuses to start if invalid).

| Var                                       | Default               | Notes                                  |
| ----------------------------------------- | --------------------- | -------------------------------------- |
| `NODE_ENV`                                | development           | development \| test \| production      |
| `PORT`                                    | 3000                  |                                        |
| `LOG_LEVEL`                               | info                  | pino level                             |
| `DATABASE_URL`                            | — (required)          | postgres connection string             |
| `DB_POOL_MAX`                             | 10                    | pg pool size                           |
| `REDIS_URL`                               | — (required)          | redis:// or rediss://                  |
| `CACHE_TTL_SECONDS`                       | 60                    | 0 disables caching writes              |
| `CORS_ORIGINS`                            | http://localhost:5173 | comma-separated                        |
| `RATE_LIMIT_WINDOW_MS` / `RATE_LIMIT_MAX` | 60000 / 300           | per IP                                 |
| `TRUST_PROXY`                             | 0                     | hops of reverse proxy (1 on most PaaS) |

## Claude Code

`.claude/CLAUDE.md` (project memory), `.claude/settings.json` (permissions), `.claude/agents/*`, `.claude/skills/*`.
