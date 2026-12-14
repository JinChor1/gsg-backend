# GSG School Admin — API

[![CI](https://github.com/JinChor1/gsg-backend/actions/workflows/ci.yml/badge.svg)](https://github.com/JinChor1/gsg-backend/actions/workflows/ci.yml)

Node.js + TypeScript REST API for administrators to register teachers and classes (GSG full-stack take-home). Frontend: [gsg-frontend](https://github.com/JinChor1/gsg-frontend).

> Status: project scaffold. Endpoints are listed in [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md) and tracked in [docs/ROADMAP.md](docs/ROADMAP.md).

**Stack:** Node 22 · TypeScript · Express 5 · PostgreSQL 17 + Drizzle ORM · Redis 7 (cache + rate limit) · Zod · pino · Jest + supertest.

## Run locally

Prerequisites: Node ≥ 22, Docker Desktop.

```bash
cp .env.example .env
npm ci
npm run db:up         # Postgres :5432 + Redis :6379
npm run db:migrate
npm run dev           # http://localhost:3000
```

Health: `GET /health/live`, `GET /health/ready`.

Tests and checks:

```bash
npm test              # or npm run test:coverage
npm run lint && npm run typecheck
```

## API

| Method | Path            | Success                   |
| ------ | --------------- | ------------------------- |
| POST   | `/api/teachers` | 201                       |
| GET    | `/api/teachers` | 200 `{ data: Teacher[] }` |
| POST   | `/api/classes`  | 201                       |
| GET    | `/api/classes`  | 200 `{ data: Class[] }`   |

Errors: 4xx/5xx with `{ "error": "message" }`. Postman collection: [docs/postman](docs/postman/).

## Assumptions

See [docs/REQUIREMENTS.md#assumptions](docs/REQUIREMENTS.md) (draft, confirmed during implementation).

## Hosted

Not deployed yet. Target: one Google Cloud free tier VM (`e2-micro`), deployed by pushing a `vX.Y.Z` tag on `main` — see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## API design suggestions

To be written (see roadmap).

## Docs

- [Requirements & assumptions](docs/REQUIREMENTS.md)
- [Decisions (ADRs)](docs/DECISIONS.md)
- [Setup log & env vars](docs/SETUP.md)
- [Roadmap, CI/CD & hosting plan](docs/ROADMAP.md)
- [GitHub & CI/CD setup, branching, releases](docs/CI-CD.md)
- [Deployment (Google Cloud free tier VM)](docs/DEPLOYMENT.md)
- Claude Code config: [.claude/](.claude/)
