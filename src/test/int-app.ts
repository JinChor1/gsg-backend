import { sql } from 'drizzle-orm'
import type { Express } from 'express'
import type { Pool } from 'pg'
import { pino } from 'pino'
import { createApp } from '../app.js'
import { loadEnv } from '../config/env.js'
import { createDb, type Database } from '../db/client.js'
import { createCache } from '../lib/cache.js'
import { createRedis, type Redis } from '../lib/redis.js'
import { CLASSES_LIST_CACHE_KEY } from '../modules/classes/classes.service.js'
import {
  TEACHERS_AVAILABLE_CACHE_KEY,
  TEACHERS_LIST_CACHE_KEY,
} from '../modules/teachers/teachers.service.js'
import { acquireIntTestLock, INT_LOCK_TIMEOUT_MS } from './int-lock.js'

/**
 * `describe` when RUN_INT_TESTS=1, otherwise `describe.skip`, so integration
 * files load cleanly (nothing connects at import time) and their hooks never run.
 */
export const describeInt = process.env.RUN_INT_TESTS === '1' ? describe : describe.skip

/** Every list cache key; reset() clears them all. */
const CACHE_KEYS = [TEACHERS_LIST_CACHE_KEY, TEACHERS_AVAILABLE_CACHE_KEY, CLASSES_LIST_CACHE_KEY]

type IntContext = { app: Express; db: Database; pool: Pool; redis: Redis }

/**
 * Call inside a `describeInt` block. Registers beforeAll/afterAll that build the
 * real app over DATABASE_URL + REDIS_URL, holding the cross-file advisory lock
 * (src/test/int-lock.ts) for the whole file. Returns lazy accessors (valid once
 * beforeAll has run) and `reset()` to truncate all tables and clear cached lists.
 */
export function setupIntApp() {
  let ctx: IntContext | undefined
  let pool: Pool | undefined
  let redis: Redis | undefined
  let releaseLock: (() => Promise<void>) | undefined

  beforeAll(async () => {
    const env = loadEnv({ ...process.env, NODE_ENV: 'test' })
    const logger = pino({ level: 'silent' })
    // One connection is held by the lock; the rest serve the app.
    const created = createDb(env.DATABASE_URL, 3)
    pool = created.pool
    releaseLock = await acquireIntTestLock(pool)
    redis = createRedis(env.REDIS_URL, logger)
    await redis.connect()
    const cache = createCache(redis, logger, env.CACHE_TTL_SECONDS)
    ctx = {
      app: createApp({ env, logger, db: created.db, redis, cache }),
      db: created.db,
      pool,
      redis,
    }
  }, INT_LOCK_TIMEOUT_MS)

  afterAll(async () => {
    if (redis) {
      if (redis.status === 'ready') await redis.quit()
      else redis.disconnect()
    }
    await releaseLock?.()
    await pool?.end()
  }, INT_LOCK_TIMEOUT_MS)

  const get = (): IntContext => {
    if (!ctx) throw new Error('setupIntApp: used before beforeAll completed')
    return ctx
  }

  return {
    get app() {
      return get().app
    },
    get db() {
      return get().db
    },
    get pool() {
      return get().pool
    },
    get redis() {
      return get().redis
    },
    /** Truncate all tables (ids restart at 1) and delete every cached list. */
    async reset() {
      const current = get()
      await current.db.execute(sql`TRUNCATE TABLE classes, teachers RESTART IDENTITY CASCADE`)
      await current.redis.del(...CACHE_KEYS)
    },
  }
}
