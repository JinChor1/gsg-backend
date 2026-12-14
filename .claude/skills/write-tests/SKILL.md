---
name: write-tests
description: Write or extend Jest + supertest tests for backend code using the project's test app and fakes. Use when asked to add tests, raise coverage, or after implementing an endpoint.
---

# Write backend tests

Helpers (`src/test/test-app.ts`):

- `buildTestApp({ db?, redis?, cache? })` → `{ app, deps }` with silent logger, test env, rate limiting off.
- `createFakeRedis()` → in-memory `get/set/del/ping` jest mocks.

Route test template:

```ts
import request from 'supertest'
import { buildTestApp } from '../../test/test-app.js'

it('POST /api/teachers → 400 when email invalid', async () => {
  const { app } = buildTestApp()
  const res = await request(app)
    .post('/api/teachers')
    .send({ name: 'Mary', subject: 'Mathematics', email: 'nope', contactNumber: '68129414' })
  expect(res.status).toBe(400)
  expect(res.body).toEqual({ error: expect.stringMatching(/email/i) })
})
```

Per endpoint cover: success (status + exact shape), each invalid field, missing body, malformed JSON, conflict (409), not found, cache hit/miss/invalidation.
Run `npm test -- <path>`, finish with `npm run test:coverage` (≥ 70%).
