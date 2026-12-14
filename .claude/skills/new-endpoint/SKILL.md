---
name: new-endpoint
description: Scaffold a new backend endpoint/module (Zod schema, repository, service, router, tests, docs) following the project's layering. Use when adding or implementing an API route such as POST /api/teachers.
---

# New endpoint

1. Read the contract for the endpoint in `docs/REQUIREMENTS.md` (path, method, status, body).
2. Create/extend `src/modules/<name>/`:
   - `<name>.schema.ts` — `export const createTeacherBody = z.object({ name: z.string().trim().min(1).max(100), email: z.email().trim().toLowerCase(), ... })`
   - `<name>.repository.ts` — `export function createTeachersRepository(db: Database) { return { list() {...}, create(input) {...} } }`
   - `<name>.service.ts` — `export function createTeachersService({ repo, cache }) { ... }` business rules + cache + error mapping (`23505` → 409).
   - `<name>.routes.ts` —
     ```ts
     export function teachersRouter(deps: AppDeps) {
       const service = createTeachersService({
         repo: createTeachersRepository(deps.db),
         cache: deps.cache,
       })
       const router = Router()
       router.get('/', async (_req, res) => {
         res.json({ data: await service.list() })
       })
       router.post('/', validateBody(createTeacherBody), async (req, res) => {
         res.status(201).json(await service.create(req.body))
       })
       return router
     }
     ```
3. Mount in `src/app.ts`: `api.use('/teachers', teachersRouter(deps))`.
4. Tests: schema (it.each), service (fake repo + fake redis), routes (supertest via `buildTestApp`).
5. Update `docs/postman/gsg-api.postman_collection.json`, README API section, assumptions in `docs/REQUIREMENTS.md`.
6. Run `npm run typecheck && npm run lint && npm test && npm run build`, then the `api-contract-check` skill.
