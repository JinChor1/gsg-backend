/**
 * End-to-end tests against real Postgres + Redis. Skipped unless RUN_INT_TESTS=1
 * (CI sets it). Nothing connects at import time, so the file loads cleanly when skipped.
 *
 * Run locally (Postgres + Redis up and migrated: `npm run db:up && npm run db:migrate`),
 * either with the env vars exported:
 *   RUN_INT_TESTS=1 DATABASE_URL=postgres://... REDIS_URL=redis://... npx jest classes.int
 * or reading them from .env:
 *   RUN_INT_TESTS=1 node --env-file=.env node_modules/jest/bin/jest.js classes.int
 *
 * WARNING: truncates the `teachers` and `classes` tables of DATABASE_URL. setupIntApp()
 * (src/test/int-app.ts) serialises integration files on a Postgres advisory lock.
 */
import request from 'supertest'
import { describeInt, setupIntApp } from '../../test/int-app.js'
import { CLASSES_LIST_CACHE_KEY } from './classes.service.js'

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
const class1A = { level: 'Primary 1', name: 'Class 1A', teacherEmail: mary.email }
const created1A = { level: 'Primary 1', name: 'Class 1A', formTeacher: { name: 'Mary' } }
const class2B = { level: 'Primary 2', name: 'Class 2B', teacherEmail: john.email }
const created2B = { level: 'Primary 2', name: 'Class 2B', formTeacher: { name: 'John' } }

describeInt('classes API (Postgres + Redis integration)', () => {
  const int = setupIntApp()

  const classCount = async () =>
    (await int.pool.query<{ n: number }>('SELECT count(*)::int AS n FROM classes')).rows[0]?.n

  beforeEach(async () => {
    await int.reset()
    // Seed through the API so normalisation matches production.
    await request(int.app).post('/api/teachers').send(mary).expect(201)
    await request(int.app).post('/api/teachers').send(john).expect(201)
  })

  it('creates a class and lists it with the form teacher name', async () => {
    await request(int.app).post('/api/classes').send(class1A).expect(201, created1A)
    await request(int.app).post('/api/classes').send(class2B).expect(201, created2B)
    await request(int.app)
      .get('/api/classes')
      .expect('Content-Type', /^application\/json/)
      .expect(200, { data: [created1A, created2B] })
  })

  it('400 for an unknown teacher email (NOT NULL on form_teacher_id from the real DB)', async () => {
    await request(int.app)
      .post('/api/classes')
      .send({ ...class1A, teacherEmail: ' Nobody@Example.com ' })
      .expect(400, { error: 'No teacher with email nobody@example.com' })
    expect(await classCount()).toBe(0)
  })

  it('409 when the teacher is already a form teacher', async () => {
    await request(int.app).post('/api/classes').send(class1A).expect(201)
    await request(int.app)
      .post('/api/classes')
      .send({ level: 'Primary 3', name: 'Class 3C', teacherEmail: mary.email })
      .expect(409, {
        error: 'Teacher teachermary@gmail.com is already the form teacher of another class',
      })
    expect(await classCount()).toBe(1)
  })

  it('409 when the level + name already exists (another teacher)', async () => {
    await request(int.app).post('/api/classes').send(class1A).expect(201)
    await request(int.app)
      .post('/api/classes')
      .send({ ...class1A, teacherEmail: john.email })
      .expect(409, { error: 'Class Class 1A in Primary 1 already exists' })
    expect(await classCount()).toBe(1)
  })

  it('409 with the form-teacher message when both unique indexes are violated', async () => {
    // Pins Postgres' index check order (classes_form_teacher_unique first), which
    // src/test/fake-db.ts mirrors.
    await request(int.app).post('/api/classes').send(class1A).expect(201)
    await request(int.app).post('/api/classes').send(class1A).expect(409, {
      error: 'Teacher teachermary@gmail.com is already the form teacher of another class',
    })
    expect(await classCount()).toBe(1)
  })

  it('matches the teacher email case-insensitively', async () => {
    await request(int.app)
      .post('/api/classes')
      .send({ ...class1A, teacherEmail: '  TeacherMary@GMAIL.com ' })
      .expect(201, created1A)
  })

  it('invalidates the cached list (the full {data} body string) after a create', async () => {
    await request(int.app).post('/api/classes').send(class1A).expect(201)
    await request(int.app)
      .get('/api/classes')
      .expect(200, { data: [created1A] })
    // Cache write is fire-and-forget; wait until it lands.
    for (let i = 0; i < 50 && (await int.redis.get(CLASSES_LIST_CACHE_KEY)) === null; i++) {
      await new Promise((r) => setTimeout(r, 10))
    }
    expect(await int.redis.get(CLASSES_LIST_CACHE_KEY)).toBe(JSON.stringify({ data: [created1A] }))

    await request(int.app).post('/api/classes').send(class2B).expect(201)
    expect(await int.redis.get(CLASSES_LIST_CACHE_KEY)).toBeNull()
    await request(int.app)
      .get('/api/classes')
      .expect(200, { data: [created1A, created2B] })
  })

  it('rejects a NUL character in the name with 400 before it reaches Postgres', async () => {
    await request(int.app)
      .post('/api/classes')
      .send({ ...class1A, name: 'Class\u00001A' })
      .expect(400, { error: 'name: Must not contain control or invisible characters' })
    expect(await classCount()).toBe(0)
  })
})
