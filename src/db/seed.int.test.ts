/**
 * Seed against real Postgres + Redis. Skipped unless RUN_INT_TESTS=1 (CI sets it).
 * WARNING: truncates the `teachers` and `classes` tables of DATABASE_URL; see
 * src/modules/classes/classes.int.test.ts for how to run locally.
 */
import { pino } from 'pino'
import request from 'supertest'
import { CLASSES_LIST_CACHE_KEY } from '../modules/classes/classes.service.js'
import { TEACHERS_LIST_CACHE_KEY } from '../modules/teachers/teachers.service.js'
import { describeInt, setupIntApp } from '../test/int-app.js'
import { clearListCaches, seed } from './seed.js'

const pdfTeachers = {
  data: [
    {
      name: 'Mary',
      subject: 'Mathematics',
      email: 'teachermary@gmail.com',
      contactNumber: '68129414',
    },
    {
      name: 'Ken',
      subject: 'Mother Tongue Language',
      email: 'teacherken@gmail.com',
      contactNumber: '61824191',
    },
  ],
}
const pdfClasses = {
  data: [
    { level: 'Primary 1', name: 'Class 1A', formTeacher: { name: 'Mary' } },
    { level: 'Primary 2', name: 'Class 2B', formTeacher: { name: 'Ken' } },
  ],
}
const john = {
  name: 'John',
  subject: 'English Language',
  email: 'john@example.com',
  contactNumber: '91234567',
}
const class3C = { level: 'Primary 3', name: 'Class 3C' }

const allInserted = { teachers: { inserted: 2, skipped: 0 }, classes: { inserted: 2, skipped: 0 } }

describeInt('seed (Postgres + Redis integration)', () => {
  const int = setupIntApp()
  const silent = pino({ level: 'silent' })

  const count = async (table: 'teachers' | 'classes') =>
    (await int.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table}`)).rows[0]?.n

  beforeEach(() => int.reset())

  it('seeds an empty database with exactly the assignment PDF data', async () => {
    await expect(seed(int.db, { reset: false })).resolves.toEqual(allInserted)
    await request(int.app).get('/api/teachers').expect(200, pdfTeachers)
    await request(int.app).get('/api/classes').expect(200, pdfClasses)
  })

  it('is idempotent: a re-run inserts nothing and creates no duplicates', async () => {
    await seed(int.db, { reset: false })
    await expect(seed(int.db, { reset: false })).resolves.toEqual({
      teachers: { inserted: 0, skipped: 2 },
      classes: { inserted: 0, skipped: 2 },
    })
    expect(await count('teachers')).toBe(2)
    expect(await count('classes')).toBe(2)
    await request(int.app).get('/api/classes').expect(200, pdfClasses)
  })

  it('keeps existing data and adds only what is missing', async () => {
    await request(int.app).post('/api/teachers').send(john).expect(201)
    await request(int.app)
      .post('/api/classes')
      .send({ ...class3C, teacherEmail: john.email })
      .expect(201)

    await expect(seed(int.db, { reset: false })).resolves.toEqual(allInserted)
    await request(int.app)
      .get('/api/teachers')
      .expect(200, { data: [john, ...pdfTeachers.data] })
    await request(int.app)
      .get('/api/classes')
      .expect(200, { data: [{ ...class3C, formTeacher: { name: 'John' } }, ...pdfClasses.data] })
  })

  it('skips a class whose form teacher already has a class, without failing', async () => {
    await request(int.app).post('/api/teachers').send(pdfTeachers.data[0]).expect(201)
    await request(int.app)
      .post('/api/classes')
      .send({ ...class3C, teacherEmail: 'teachermary@gmail.com' })
      .expect(201)

    await expect(seed(int.db, { reset: false })).resolves.toEqual({
      teachers: { inserted: 1, skipped: 1 },
      classes: { inserted: 1, skipped: 1 },
    })
    await request(int.app)
      .get('/api/classes')
      .expect(200, {
        data: [{ ...class3C, formTeacher: { name: 'Mary' } }, pdfClasses.data[1]],
      })
  })

  it('skips a class whose level + name already exists, without failing', async () => {
    await request(int.app).post('/api/teachers').send(john).expect(201)
    await request(int.app)
      .post('/api/classes')
      .send({ level: 'Primary 1', name: 'Class 1A', teacherEmail: john.email })
      .expect(201)

    await expect(seed(int.db, { reset: false })).resolves.toEqual({
      teachers: { inserted: 2, skipped: 0 },
      classes: { inserted: 1, skipped: 1 },
    })
    await request(int.app)
      .get('/api/classes')
      .expect(200, {
        data: [
          { level: 'Primary 1', name: 'Class 1A', formTeacher: { name: 'John' } },
          pdfClasses.data[1],
        ],
      })
  })

  it('does not swallow an unknown form teacher (NOT NULL) and rolls back', async () => {
    await expect(
      seed(
        int.db,
        { reset: false },
        {
          teachers: [{ ...pdfTeachers.data[0]!, subject: 'Mathematics' }],
          classes: [{ level: 'Primary 1', name: 'Class X', teacherEmail: 'nobody@example.com' }],
        },
      ),
    ).rejects.toMatchObject({ cause: { code: '23502' } })
    const teacherCount = await int.pool.query<{ n: string }>(
      'SELECT count(*)::text AS n FROM teachers',
    )
    expect(teacherCount.rows[0]?.n).toBe('0')
  })

  it('reset: wipes existing data and reseeds with ids restarting at 1', async () => {
    await request(int.app).post('/api/teachers').send(john).expect(201)
    await request(int.app)
      .post('/api/classes')
      .send({ ...class3C, teacherEmail: john.email })
      .expect(201)
    await seed(int.db, { reset: false })

    await expect(seed(int.db, { reset: true })).resolves.toEqual(allInserted)
    await request(int.app).get('/api/teachers').expect(200, pdfTeachers)
    await request(int.app).get('/api/classes').expect(200, pdfClasses)
    const ids = await int.pool.query<{ id: number }>('SELECT id FROM teachers ORDER BY id')
    expect(ids.rows.map((r) => r.id)).toEqual([1, 2])
  })

  it('clearListCaches makes the GET endpoints serve the seeded lists', async () => {
    // Populate the cache with the empty lists (the write-back is fire-and-forget).
    await request(int.app).get('/api/teachers').expect(200, { data: [] })
    await request(int.app).get('/api/classes').expect(200, { data: [] })
    for (
      let i = 0;
      i < 50 &&
      ((await int.redis.get(TEACHERS_LIST_CACHE_KEY)) === null ||
        (await int.redis.get(CLASSES_LIST_CACHE_KEY)) === null);
      i++
    ) {
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
    expect(await int.redis.get(TEACHERS_LIST_CACHE_KEY)).toBe('{"data":[]}')
    expect(await int.redis.get(CLASSES_LIST_CACHE_KEY)).toBe('{"data":[]}')

    await seed(int.db, { reset: false })
    await expect(clearListCaches(int.redis, silent)).resolves.toBe(true)

    expect(await int.redis.get(TEACHERS_LIST_CACHE_KEY)).toBeNull()
    expect(await int.redis.get(CLASSES_LIST_CACHE_KEY)).toBeNull()
    await request(int.app).get('/api/teachers').expect(200, pdfTeachers)
    await request(int.app).get('/api/classes').expect(200, pdfClasses)
  })
})
