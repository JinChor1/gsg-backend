# Roadmap (backend)

All optional assignment items are in scope except hosting, which was decided against (see ADR-013).

## Phase 1 — Core API

- [x] `teachers` module: `POST /api/teachers` (201), `GET /api/teachers` (200, cached)
- [x] `classes` module: `POST /api/classes` (201, one-form-class rule → 409), `GET /api/classes` (200, join, cached)
- [x] Confirm assumptions A1–A11 in `docs/REQUIREMENTS.md` (confirmed with the owner 2026-12-14; Figma screen mapping still unchecked)
- [x] Seed script (`npm run db:seed`, `-- --reset`) with the sample data from the PDF; run in CI

## Phase 2 — Optional items from the assignment

- [x] **Unit tests** — schema, service, route tests (≥ 70%, aim 90% on modules) + DB integration tests (`*.int.test.ts`, run in CI against Postgres/Redis): ~99% statements
- [x] **Postman collection** — `docs/postman/gsg-api.postman_collection.json` + `gsg-local` environment; every request has tests; run in CI by newman
- [ ] **API design suggestions** in README (e.g. return created resource + `Location` header, ids in responses, pagination `?page&limit` with `meta`, `PATCH/DELETE`, `GET /api/teachers?available=true` for the class form, OpenAPI spec, consistent error `code` field)
- [ ] **README** — run instructions, assumptions (hosted links: not applicable)
- [ ] OpenAPI 3.1 document (`docs/openapi.yaml`) generated from Zod (`zod-openapi`) — optional extra
- [x] **Hosting** — decided against (optional item); see ADR-013

## Phase 3 — GitHub + CI/CD: done 2026-12-14

Public repo, branch model (`main` / `dev_main` / `feat|fix|chore|hotfix/*`), CI on every PR, tag-based GitHub Releases, Dependabot. Details: [CI-CD.md](CI-CD.md).

## Hosting

Not pursued: it is optional in the assignment (ADR-013). The app is evaluated by running it locally (README).
