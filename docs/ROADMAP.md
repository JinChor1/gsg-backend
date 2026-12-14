# Roadmap (backend)

All optional assignment items are in scope except hosting, which is planned below and decided later.

## Phase 1 — Core API (next)

- [ ] `teachers` module: `POST /api/teachers` (201), `GET /api/teachers` (200, cached)
- [ ] `classes` module: `POST /api/classes` (201, one-form-class rule → 409), `GET /api/classes` (200, join, cached)
- [ ] Confirm assumptions A1–A10 in `docs/REQUIREMENTS.md` against Figma
- [ ] Seed script (`npm run db:seed`) with the sample data from the PDF

## Phase 2 — Optional items from the assignment

- [ ] **Unit tests** — schema, service, route tests (≥ 70%, aim 90% on modules) + DB integration tests (`*.int.test.ts`)
- [ ] **Postman collection** — `docs/postman/gsg-api.postman_collection.json` (skeleton exists) with tests per request and an environment file
- [ ] **API design suggestions** in README (e.g. return created resource + `Location` header, ids in responses, pagination `?page&limit` with `meta`, `PATCH/DELETE`, `GET /api/teachers?available=true` for the class form, OpenAPI spec, consistent error `code` field)
- [ ] **README** — run instructions, assumptions, hosted links (placeholder until hosting)
- [ ] OpenAPI 3.1 document (`docs/openapi.yaml`) generated from Zod (`zod-openapi`) — optional extra
- [ ] **Hosting** — see plan below (decision deferred)

## Phase 3 — GitHub + CI/CD: done 2026-12-14 ([CI-CD.md](CI-CD.md)); first deploy waits for the VM

Repo: `gsg-backend` (public). Branch protection on `main` (PR + green checks).

`.github/workflows/ci.yml` (on PR and push to main):

1. `actions/checkout`, `actions/setup-node` (22, npm cache)
2. `npm ci`
3. `npm run format:check` · `npm run lint` · `npm run typecheck`
4. Service containers `postgres:17-alpine`, `redis:7-alpine` → `npm run db:migrate`
5. `npm run test:coverage` (+ `RUN_INT_TESTS=1`), upload coverage artifact
6. `npm run build`; `docker build` to verify the image
7. `npm audit --omit=dev --audit-level=high`

Extras: Dependabot (npm + actions, weekly), CodeQL, `concurrency` to cancel superseded runs, PR template.
`.github/workflows/deploy.yml` (on push to main after CI): run migrations against the hosted DB, then deploy — shape depends on the hosting choice.

## Hosting plan (decided: Google Cloud free tier `e2-micro` VM — see ADR-013 and DEPLOYMENT.md; options below kept for reference)

| Option                                       | API                         | Postgres                            | Redis                       | Cost                                  | Notes                                                              |
| -------------------------------------------- | --------------------------- | ----------------------------------- | --------------------------- | ------------------------------------- | ------------------------------------------------------------------ |
| **A. Render** (simplest)                     | Render Web Service (Docker) | Render Postgres                     | Render Key Value            | Free tier sleeps; ~US$7+/mo always-on | Deploy hook from GH Actions; built-in health check `/health/ready` |
| **B. Railway**                               | Railway service             | Railway Postgres                    | Railway Redis               | Usage-based (~US$5/mo)                | One project for all three; easy env wiring                         |
| **C. Fly.io + Neon + Upstash** (performance) | Fly Machine in SIN region   | Neon serverless PG (ap-southeast-1) | Upstash Redis (`rediss://`) | Mostly free tiers                     | Low latency for SG users; `flyctl deploy` from Actions             |
| **D. AWS** (production-grade)                | ECS Fargate / App Runner    | RDS Postgres                        | ElastiCache                 | Highest                               | Overkill for take-home, best for real school rollout               |

Recommendation: **C** for performance (SG region, edge-ish) or **A** for least effort. Whichever is chosen: set `NODE_ENV=production`, `TRUST_PROXY=1`, `CORS_ORIGINS=<frontend URL>`, run `db:migrate` before release, point health check at `/health/ready`.
