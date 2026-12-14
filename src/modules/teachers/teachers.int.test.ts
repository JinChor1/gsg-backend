/**
 * End-to-end tests against real Postgres + Redis. Skipped unless RUN_INT_TESTS=1
 * (CI sets it). Nothing connects at import time, so the file loads cleanly when skipped.
 *
 * Run locally (Postgres + Redis up and migrated: `npm run db:up && npm run db:migrate`),
 * either with the env vars exported:
 *   RUN_INT_TESTS=1 DATABASE_URL=postgres://... REDIS_URL=redis://... npx jest teachers.int
 * or reading them from .env:
 *   RUN_INT_TESTS=1 node --env-file=.env node_modules/jest/bin/jest.js teachers.int
 *
 * WARNING: truncates the `teachers` and `classes` tables of DATABASE_URL.
 */
import { sql } from 'drizzle-orm'
import type { Express } from 'express'
import type { Pool } from 'pg'
import { pino } from 'pino'
import request from 'supertest'
import { createApp } from '../../app.js'
import { loadEnv } from '../../config/env.js'
import { createDb, type Database } from '../../db/client.js'
import { createCache } from '../../lib/cache.js'
import { createRedis, type Redis } from '../../lib/redis.js'
import { TEACHERS_LIST_CACHE_KEY } from './teachers.service.js'

const describeInt = process.env.RUN_INT_TESTS === '1' ? describe : describe.skip

const mary = {
  name: 'Mary',
  subject: 'Mathematics',
  email: 'teachermary@gmail.com',
  contactNumber: '68129414',
}
const john = {
  name: 'John',
  subject: 'English',
  email: 'john@example.com',
  contactNumber: '91234567',
}

describeInt('teachers API (Postgres + Redis integration)', () => {
  let app: Express
  let db: Database
  let pool: Pool
  let redis: Redis

  beforeAll(async () => {
    const env = loadEnv({ ...process.env, NODE_ENV: 'test' })
    const logger = pino({ level: 'silent' })
    ;({ db, pool } = createDb(env.DATABASE_URL, 2))
    redis = createRedis(env.REDIS_URL, logger)
    await redis.connect()
    const cache = createCache(redis, logger, env.CACHE_TTL_SECONDS)
    app = createApp({ env, logger, db, redis, cache })
  })

  beforeEach(async () => {
    await db.execute(sql`TRUNCATE TABLE classes, teachers RESTART IDENTITY CASCADE`)
    await redis.del(TEACHERS_LIST_CACHE_KEY)
  })

  afterAll(async () => {
    await redis?.quit()
    await pool?.end()
  })

  it('creates teachers and lists them in insertion order', async () => {
    await request(app).post('/api/teachers').send(mary).expect(201, mary)
    await request(app).post('/api/teachers').send(john).expect(201, john)
    const res = await request(app).get('/api/teachers').expect(200)
    expect(res.body).toEqual({ data: [mary, john] })
  })

  it('persists normalised values', async () => {
    await request(app)
      .post('/api/teachers')
      .send({ ...mary, name: ' Mary ', email: ' TeacherMary@GMAIL.com ' })
      .expect(201, mary)
    const { rows } = await pool.query('SELECT name, email FROM teachers')
    expect(rows).toEqual([{ name: 'Mary', email: 'teachermary@gmail.com' }])
  })

  it('returns 409 from the real unique index for a duplicate email in a different case', async () => {
    await request(app).post('/api/teachers').send(mary).expect(201)
    await request(app)
      .post('/api/teachers')
      .send({ ...john, email: 'TEACHERMARY@gmail.com' })
      .expect(409, { error: 'A teacher with email teachermary@gmail.com already exists' })
    const res = await request(app).get('/api/teachers').expect(200)
    expect(res.body).toEqual({ data: [mary] })
  })

  it('rejects a NUL character in the name with 400 before it reaches Postgres', async () => {
    await request(app)
      .post('/api/teachers')
      .send({ ...mary, name: 'Ma\u0000ry' })
      .expect(400, { error: 'name: Must not contain control or invisible characters' })
    const { rows } = await pool.query('SELECT count(*)::int AS n FROM teachers')
    expect(rows).toEqual([{ n: 0 }])
  })

  it('invalidates the cached list after a create', async () => {
    await request(app).post('/api/teachers').send(mary).expect(201)
    await request(app)
      .get('/api/teachers')
      .expect(200, { data: [mary] })
    // Cache write is fire-and-forget; wait until it lands.
    for (let i = 0; i < 50 && (await redis.get(TEACHERS_LIST_CACHE_KEY)) === null; i++) {
      await new Promise((r) => setTimeout(r, 10))
    }
    expect(JSON.parse((await redis.get(TEACHERS_LIST_CACHE_KEY)) ?? 'null')).toEqual({
      data: [mary],
    })

    await request(app).post('/api/teachers').send(john).expect(201)
    expect(await redis.get(TEACHERS_LIST_CACHE_KEY)).toBeNull()
    await request(app)
      .get('/api/teachers')
      .expect(200, { data: [mary, john] })
  })
})
