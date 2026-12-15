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
 * WARNING: truncates the `teachers` and `classes` tables of DATABASE_URL. setupIntApp()
 * (src/test/int-app.ts) serialises integration files on a Postgres advisory lock.
 */
import request from 'supertest'
import { describeInt, setupIntApp } from '../../test/int-app.js'
import { TEACHERS_AVAILABLE_CACHE_KEY, TEACHERS_LIST_CACHE_KEY } from './teachers.service.js'

const mary = {
  name: 'Mary',
  subject: 'Mathematics',
  email: 'teachermary@gmail.com',
  contactNumber: '68129414',
}
const john = {
  name: 'John',
  subject: 'English Language',
  email: 'john@example.com',
  contactNumber: '91234567',
}

describeInt('teachers API (Postgres + Redis integration)', () => {
  const int = setupIntApp()

  beforeEach(() => int.reset())

  it('creates teachers and lists them in insertion order', async () => {
    await request(int.app).post('/api/teachers').send(mary).expect(201, mary)
    await request(int.app).post('/api/teachers').send(john).expect(201, john)
    const res = await request(int.app).get('/api/teachers').expect(200)
    expect(res.body).toEqual({ data: [mary, john] })
  })

  it('persists normalised values', async () => {
    await request(int.app)
      .post('/api/teachers')
      .send({ ...mary, name: ' Mary ', email: ' TeacherMary@GMAIL.com ' })
      .expect(201, mary)
    const { rows } = await int.pool.query('SELECT name, email FROM teachers')
    expect(rows).toEqual([{ name: 'Mary', email: 'teachermary@gmail.com' }])
  })

  it('returns 409 from the real unique index for a duplicate email in a different case', async () => {
    await request(int.app).post('/api/teachers').send(mary).expect(201)
    await request(int.app)
      .post('/api/teachers')
      .send({ ...john, email: 'TEACHERMARY@gmail.com' })
      .expect(409, { error: 'A teacher with email teachermary@gmail.com already exists' })
    const res = await request(int.app).get('/api/teachers').expect(200)
    expect(res.body).toEqual({ data: [mary] })
  })

  it('rejects a NUL character in the name with 400 before it reaches Postgres', async () => {
    await request(int.app)
      .post('/api/teachers')
      .send({ ...mary, name: 'Ma\u0000ry' })
      .expect(400, { error: 'name: Must not contain control or invisible characters' })
    const { rows } = await int.pool.query('SELECT count(*)::int AS n FROM teachers')
    expect(rows).toEqual([{ n: 0 }])
  })

  it('invalidates the cached list after a create', async () => {
    await request(int.app).post('/api/teachers').send(mary).expect(201)
    await request(int.app)
      .get('/api/teachers')
      .expect(200, { data: [mary] })
    // Cache write is fire-and-forget; wait until it lands.
    for (let i = 0; i < 50 && (await int.redis.get(TEACHERS_LIST_CACHE_KEY)) === null; i++) {
      await new Promise((r) => setTimeout(r, 10))
    }
    expect(JSON.parse((await int.redis.get(TEACHERS_LIST_CACHE_KEY)) ?? 'null')).toEqual({
      data: [mary],
    })

    await request(int.app).post('/api/teachers').send(john).expect(201)
    expect(await int.redis.get(TEACHERS_LIST_CACHE_KEY)).toBeNull()
    await request(int.app)
      .get('/api/teachers')
      .expect(200, { data: [mary, john] })
  })

  describe('GET /api/teachers?available=true', () => {
    const ken = {
      name: 'Ken',
      subject: 'Mother Tongue Language',
      email: 'teacherken@gmail.com',
      contactNumber: '61824191',
    }

    /** Waits for the fire-and-forget cache write of `key`. */
    async function cached(key: string) {
      for (let i = 0; i < 50 && (await int.redis.get(key)) === null; i++) {
        await new Promise((r) => setTimeout(r, 10))
      }
      return JSON.parse((await int.redis.get(key)) ?? 'null') as unknown
    }

    beforeEach(async () => {
      for (const t of [mary, john, ken]) {
        await request(int.app).post('/api/teachers').send(t).expect(201)
      }
    })

    it('excludes form teachers via the real NOT EXISTS query, keeping id order', async () => {
      await request(int.app)
        .post('/api/classes')
        .send({ level: 'Primary 1', name: 'Class 1A', teacherEmail: john.email })
        .expect(201)
      await request(int.app)
        .get('/api/teachers?available=true')
        .expect(200, { data: [mary, ken] })
      await request(int.app)
        .get('/api/teachers?available=false')
        .expect(200, { data: [mary, john, ken] })
    })

    it('returns 400 for an invalid value', async () => {
      await request(int.app)
        .get('/api/teachers?available=yes')
        .expect(400, { error: 'available: Must be true or false' })
    })

    it('is cached under its own key and invalidated by POST /api/classes', async () => {
      await request(int.app)
        .get('/api/teachers?available=true')
        .expect(200, { data: [mary, john, ken] })
      await request(int.app).get('/api/teachers').expect(200)
      expect(await cached(TEACHERS_AVAILABLE_CACHE_KEY)).toEqual({ data: [mary, john, ken] })
      expect(await cached(TEACHERS_LIST_CACHE_KEY)).toEqual({ data: [mary, john, ken] })

      await request(int.app)
        .post('/api/classes')
        .send({ level: 'Primary 1', name: 'Class 1A', teacherEmail: mary.email })
        .expect(201)
      expect(await int.redis.get(TEACHERS_AVAILABLE_CACHE_KEY)).toBeNull()
      expect(await int.redis.get(TEACHERS_LIST_CACHE_KEY)).not.toBeNull()
      await request(int.app)
        .get('/api/teachers?available=true')
        .expect(200, { data: [john, ken] })
    })

    it('uses the classes_form_teacher_unique index for the NOT EXISTS probe', async () => {
      // Tiny tables would be seq-scanned; disable that to see the index is usable.
      const client = await int.pool.connect()
      try {
        await client.query('BEGIN')
        await client.query('SET LOCAL enable_seqscan = off')
        const { rows } = await client.query<{ 'QUERY PLAN': string }>(
          'EXPLAIN SELECT name FROM teachers t WHERE NOT EXISTS ' +
            '(SELECT 1 FROM classes c WHERE c.form_teacher_id = t.id) ORDER BY t.id',
        )
        expect(rows.map((r) => r['QUERY PLAN']).join('\n')).toMatch(/classes_form_teacher_unique/)
      } finally {
        await client.query('ROLLBACK')
        client.release()
      }
    })
  })
})
