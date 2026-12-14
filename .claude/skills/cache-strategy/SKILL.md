---
name: cache-strategy
description: Apply the project's Redis caching pattern (read-through, namespaced keys, invalidate on write, fail-open) to a read endpoint. Use when adding caching or debugging stale data.
---

# Cache strategy

Pattern (`src/lib/cache.ts`):

```ts
const KEYS = { teachersList: 'teachers:list', classesList: 'classes:list' } as const

list: () => cache.getOrSet(KEYS.teachersList, () => repo.list()) // read-through, TTL = CACHE_TTL_SECONDS
create: async (input) => {
  const t = await repo.create(input)
  await cache.invalidate(KEYS.teachersList)
  return t
}
```

Rules:

- Invalidate **after** the DB write commits; invalidate every list the write affects (e.g. if teacher names appear in classes, updating a teacher invalidates `classes:list` too).
- Keys: `<resource>:<view>[:<params>]`; include query params (page, filter) in the key.
- TTL is a safety net, not the consistency mechanism.
- Cache failures never fail requests (already handled in `createCache`).
- Test: miss → loader called; hit → loader not called; write → key deleted.
- Debug stale data: `docker compose exec redis redis-cli KEYS '*'`, `TTL <key>`, `DEL <key>`.
