import type { Redis } from 'ioredis'
import { pino } from 'pino'
import { createApp, type AppDeps } from '../app.js'
import { loadEnv } from '../config/env.js'
import type { Database } from '../db/client.js'
import { createCache } from '../lib/cache.js'

/** Minimal in-memory Redis stand-in for unit tests. Extend as needed. */
export function createFakeRedis() {
  const store = new Map<string, string>()
  return {
    store,
    get: jest.fn(async (k: string) => store.get(k) ?? null),
    set: jest.fn(async (k: string, v: string) => {
      store.set(k, v)
      return 'OK'
    }),
    del: jest.fn(async (...keys: string[]) => keys.filter((k) => store.delete(k)).length),
    ping: jest.fn(async () => 'PONG'),
  }
}

export function buildTestApp(overrides: Partial<AppDeps> = {}) {
  const env = loadEnv({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgres://test:test@localhost:5432/test',
    REDIS_URL: 'redis://localhost:6379',
  })
  const logger = pino({ level: 'silent' })
  const redis = (overrides.redis ?? createFakeRedis()) as unknown as Redis
  const db = (overrides.db ?? {
    execute: jest.fn(async () => ({ rows: [] })),
  }) as unknown as Database
  const deps: AppDeps = {
    env,
    logger,
    redis,
    db,
    cache: createCache(redis, logger, env.CACHE_TTL_SECONDS),
    ...overrides,
  }
  return { app: createApp(deps), deps }
}
