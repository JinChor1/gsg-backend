# GSG School Admin — API

[![CI](https://github.com/JinChor1/gsg-backend/actions/workflows/ci.yml/badge.svg)](https://github.com/JinChor1/gsg-backend/actions/workflows/ci.yml)

Node.js + TypeScript REST API for administrators to register teachers and classes (GSG full-stack take-home). Frontend: [gsg-frontend](https://github.com/JinChor1/gsg-frontend).

> Status: all four endpoints and every optional item except hosting are done: tests, Postman collection, seed script, OpenAPI document, Docker Compose stack ([docs/ROADMAP.md](docs/ROADMAP.md)).

**Stack:** Node 22 · TypeScript · Express 5 · PostgreSQL 17 + Drizzle ORM · Redis 7 (cache + rate limit) · Zod · pino · Jest + supertest.

## Run it

Two ways, both need [Docker Desktop](https://www.docker.com/products/docker-desktop/) (or Docker Engine with Compose v2). Check with `docker compose version`.

|             | Option A: everything in Docker                  | Option B: API on your machine |
| ----------- | ----------------------------------------------- | ----------------------------- |
| Use it to   | try the API, run the Postman collection, review | develop with hot reload       |
| Needs       | Docker only                                     | Docker + Node ≥ 22            |
| API runs as | the production image                            | `npm run dev` (tsx watch)     |

Both use ports **3000** (API), **5432** (Postgres) and **6379** (Redis), so run one at a time.

### Option A: full stack with Docker Compose

From the repo root:

```bash
docker compose up -d --build --wait
```

This builds the API image, starts Postgres and Redis, waits until they are healthy, applies the database migrations, then starts the API. `--wait` returns once everything reports healthy (first build: a minute or two).

Check it:

```bash
curl http://localhost:3000/health/ready     # {"status":"ok","db":true,"redis":true}
curl http://localhost:3000/api/teachers     # {"data":[]}
```

Load the assignment's sample data (Mary, Ken, Class 1A, Class 2B):

```bash
docker compose run --rm api node dist/db/seed.cli.js          # adds missing rows only; safe to re-run
docker compose run --rm api node dist/db/seed.cli.js --reset  # empties teachers + classes first
```

Everyday commands:

| Task                        | Command                                                               |
| --------------------------- | --------------------------------------------------------------------- |
| Status                      | `docker compose ps`                                                   |
| Follow the API logs         | `docker compose logs -f api` (all services: `docker compose logs -f`) |
| Rebuild after changing code | `docker compose up -d --build --wait`                                 |
| Clean rebuild               | `docker compose build --no-cache api && docker compose up -d --wait`  |
| Stop (keeps the data)       | `docker compose down`                                                 |
| Stop and delete the data    | `docker compose down -v`                                              |
| psql shell                  | `docker compose exec postgres psql -U gsg -d gsg`                     |
| Redis shell                 | `docker compose exec redis redis-cli`                                 |

npm shortcuts for the same: `npm run docker:up`, `docker:logs`, `docker:seed` (`npm run docker:seed -- --reset`), `docker:down`.

Notes:

- The database lives in the `pgdata` volume, so data survives `down` and restarts; only `down -v` deletes it.
- Seed after `up`: the seed doesn't run migrations, so the tables must exist first.
- The credentials in `docker-compose.yml` (`gsg`/`gsg`) are for local use only.
- Troubleshooting: "port is already allocated" means something else uses 3000/5432/6379 (often `npm run dev` or a local Postgres); stop it or change the left-hand port in `docker-compose.yml`. If `--wait` fails, `docker compose logs api` shows why (a failed migration stops the API from starting).

### Option B: API on your machine, databases in Docker

```bash
cp .env.example .env
npm ci
npm run db:up         # only Postgres :5432 + Redis :6379
npm run db:migrate
npm run db:seed       # optional: sample data (-- --reset to empty the tables first)
npm run dev           # http://localhost:3000, restarts on file changes
```

Stop the databases with `npm run db:down` (data kept) or `docker compose down -v` (data deleted).

Health: `GET /health/live` (process up), `GET /health/ready` (Postgres and Redis reachable).

Tests and checks:

```bash
npm test              # or npm run test:coverage
npm run lint && npm run typecheck
npm run test:postman  # Postman collection via newman, against a running server on :3000
```

Postman: import `docs/postman/gsg-api.postman_collection.json` and the `gsg-local` environment from the same folder, then run the collection in order (Collection Runner). Every request has tests, and it can be re-run against a non-empty database. `npm run test:postman` runs the same collection from the command line against either option above.

## API

| Method | Path                           | Success                                                  |
| ------ | ------------------------------ | -------------------------------------------------------- |
| POST   | `/api/teachers`                | 201                                                      |
| GET    | `/api/teachers`                | 200 `{ data: Teacher[] }`                                |
| GET    | `/api/teachers?available=true` | 200 `{ data: Teacher[] }`, only teachers without a class |
| POST   | `/api/classes`                 | 201 `Class`                                              |
| GET    | `/api/classes`                 | 200 `{ data: Class[] }`                                  |

`available` is optional: `true` lists only teachers who are not yet a form teacher (for the Add Class form), `false` or omitted lists all of them; any other value gets `400` `{ "error": "available: Must be true or false" }`.

Errors: 4xx/5xx with `{ "error": "message" }`. Full contract: [docs/openapi.json](docs/openapi.json) (OpenAPI 3.1, generated from the validation schemas with `npm run docs:openapi`; open it in [Swagger Editor](https://editor.swagger.io/) or import it into Postman). Postman collection: [docs/postman](docs/postman/).

## Assumptions

The assignment leaves some rules open; these were confirmed with the project owner (full table: [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md#assumptions)):

- Teacher emails are unique, compared case-insensitively (trimmed and stored lower-cased); a duplicate gets `409`.
- `contactNumber` is an 8-digit Singapore number starting with 6, 8 or 9.
- `subject` must be one of the 9 subjects in the Figma design (English Language, Mother Tongue Language, Mathematics, Science, Art, Music, Physical Education, Social Studies, Character and Citizenship Education); a class `level` must be one of `Primary 1` … `Primary 6`.
- Names are trimmed and must contain visible characters (no control or invisible characters).
- `POST` returns `201` with the created resource, in the same shape as a list item.
- `POST /api/classes` with a `teacherEmail` that matches no teacher gets `400`; a teacher who is already a form teacher, or a duplicate level + name, gets `409`.
- Unknown body fields are ignored; a missing or wrong `Content-Type` gets `400`.
- Lists are returned oldest first and are not paginated (the specified shape has no paging fields).
- `GET /api/teachers?available=true` (added for the Add Class form) returns only teachers who are not yet a form teacher, in the same shape and order.

## Hosted

Not hosted (optional in the assignment). Run it locally with the steps above.

## API design suggestions

The assignment fixes the four endpoints and their shapes, so this API implements them exactly. If the contract could change, these would make it easier to use and to evolve:

1. **Return identifiers.** Responses carry no `id`, so a client can't address one teacher or class. Add `id` to every resource and return `Location: /api/teachers/{id}` with each `201`.
2. **Reference teachers by id, not email.** `POST /api/classes` takes `teacherEmail`, which breaks if a teacher's email ever changes. Accept `formTeacherId` (keep `teacherEmail` during a deprecation period).
3. **Pagination and filtering.** Lists are unbounded today. Add `?limit=&cursor=` with a `meta: { nextCursor }` object alongside `data`, and filters such as `GET /api/classes?level=Primary%201`.
4. **A query for the class form.** Done: `GET /api/teachers?available=true` lists teachers who aren't yet form teachers, so the "add class" screen doesn't join two lists or hit a guaranteed `409` ([ADR-019](docs/DECISIONS.md)). The same pattern extends to other filters.
5. **Machine-readable errors.** Keep `error` for humans and add a stable `code` and `field`, e.g. `{ "error": "level: Must be one of …", "code": "VALIDATION_FAILED", "field": "level" }`, or adopt RFC 9457 `application/problem+json`. Clients then don't have to parse messages, and the messages can be reworded or translated freely.
6. **Report every validation problem at once.** Return all failing fields (`errors: [{ field, message }]`) instead of only the first, so a form can highlight everything in one round trip.
7. **Complete the resources.** `GET /api/teachers/{email or id}`, `PATCH` and `DELETE` for teachers and classes, with `409` when deleting a teacher who is still a form teacher.
8. **Use `422` for semantically invalid bodies.** `400` for malformed requests (bad JSON, wrong types) and `422` for well-formed but invalid data (unknown teacher, level outside the list) separates client bugs from user input errors.
9. **Fixed lists as resources.** Expose levels and subjects as `GET /api/levels` and `GET /api/subjects`, so the frontend's dropdowns and the API's validation can't drift apart.
10. **Version and describe the API.** Prefix with `/api/v1` before the first breaking change, and publish the OpenAPI document ([docs/openapi.json](docs/openapi.json)) as the contract that clients and tests are generated from.
11. **Explicit caching policy.** The list endpoints already answer `If-None-Match` with `304` (documented in the OpenAPI file). Adding `Cache-Control: no-cache` (always revalidate) makes that behaviour explicit to browsers and proxies instead of leaving it to their heuristics.

## Docs

- [Requirements & assumptions](docs/REQUIREMENTS.md)
- [Decisions (ADRs)](docs/DECISIONS.md)
- [Setup log & env vars](docs/SETUP.md)
- [Roadmap](docs/ROADMAP.md)
- [GitHub & CI/CD setup, branching, releases](docs/CI-CD.md)
- Claude Code config: [.claude/](.claude/)
