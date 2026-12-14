# GSG School Admin — API

[![CI](https://github.com/JinChor1/gsg-backend/actions/workflows/ci.yml/badge.svg)](https://github.com/JinChor1/gsg-backend/actions/workflows/ci.yml)

Node.js + TypeScript REST API for administrators to register teachers and classes (GSG full-stack take-home). Frontend: [gsg-frontend](https://github.com/JinChor1/gsg-frontend).

> Status: all four API endpoints, seed script and Postman collection done; API-design notes next ([docs/ROADMAP.md](docs/ROADMAP.md)).

**Stack:** Node 22 · TypeScript · Express 5 · PostgreSQL 17 + Drizzle ORM · Redis 7 (cache + rate limit) · Zod · pino · Jest + supertest.

## Run locally

Prerequisites: Node ≥ 22, Docker Desktop.

```bash
cp .env.example .env
npm ci
npm run db:up         # Postgres :5432 + Redis :6379
npm run db:migrate
npm run db:seed       # optional: the PDF's sample teachers and classes
npm run dev           # http://localhost:3000
```

`npm run db:seed` only adds sample rows that are missing, so it is safe to re-run and keeps your data; `npm run db:seed -- --reset` empties both tables first.

Health: `GET /health/live`, `GET /health/ready`.

Tests and checks:

```bash
npm test              # or npm run test:coverage
npm run lint && npm run typecheck
npm run test:postman  # Postman collection via newman, against a running server on :3000
```

Postman: import `docs/postman/gsg-api.postman_collection.json` and the `gsg-local` environment from the same folder, then run the collection in order (Collection Runner). Every request has tests, and it can be re-run against a non-empty database.

## API

| Method | Path            | Success                   |
| ------ | --------------- | ------------------------- |
| POST   | `/api/teachers` | 201                       |
| GET    | `/api/teachers` | 200 `{ data: Teacher[] }` |
| POST   | `/api/classes`  | 201 `Class`               |
| GET    | `/api/classes`  | 200 `{ data: Class[] }`   |

Errors: 4xx/5xx with `{ "error": "message" }`. Postman collection: [docs/postman](docs/postman/).

## Assumptions

See [docs/REQUIREMENTS.md#assumptions](docs/REQUIREMENTS.md) (draft, confirmed during implementation).

## Hosted

Not hosted (optional in the assignment). Run it locally with the steps above.

## API design suggestions

To be written (see roadmap).

## Docs

- [Requirements & assumptions](docs/REQUIREMENTS.md)
- [Decisions (ADRs)](docs/DECISIONS.md)
- [Setup log & env vars](docs/SETUP.md)
- [Roadmap](docs/ROADMAP.md)
- [GitHub & CI/CD setup, branching, releases](docs/CI-CD.md)
- Claude Code config: [.claude/](.claude/)
