import request from 'supertest'
import { createFakeDb, pgDriverError } from '../../test/fake-db.js'
import { buildTestApp, createFakeRedis } from '../../test/test-app.js'
import type { Teacher } from '../teachers/teachers.schema.js'
import { TEACHERS_AVAILABLE_CACHE_KEY } from '../teachers/teachers.service.js'
import { CLASSES_LIST_CACHE_KEY } from './classes.service.js'

const mary: Teacher = {
  name: 'Mary',
  subject: 'Mathematics',
  email: 'teachermary@gmail.com',
  contactNumber: '68129414',
}
const john: Teacher = {
  name: 'John',
  subject: 'English Language',
  email: 'john@example.com',
  contactNumber: '91234567',
}
const class1A = { level: 'Primary 1', name: 'Class 1A', teacherEmail: mary.email }
const class2B = { level: 'Primary 2', name: 'Class 2B', teacherEmail: john.email }
const created1A = { level: 'Primary 1', name: 'Class 1A', formTeacher: { name: 'Mary' } }
const created2B = { level: 'Primary 2', name: 'Class 2B', formTeacher: { name: 'John' } }

const LEVEL_MSG = 'Must be one of Primary 1, Primary 2, Primary 3, Primary 4, Primary 5, Primary 6'
const CONTROL_MSG = 'Must not contain control or invisible characters'
const flush = () => new Promise((r) => setImmediate(r))

function setup(classes: Array<typeof class1A> = []) {
  const fake = createFakeDb([mary, john], classes)
  const redis = createFakeRedis()
  const { app } = buildTestApp({ db: fake.db, redis: redis as never })
  return { app, fake, redis }
}

describe('POST /api/classes', () => {
  it('201 with exactly { level, name, formTeacher: { name } }', async () => {
    const { app, fake } = setup()
    const res = await request(app).post('/api/classes').send(class1A)
    expect(res.status).toBe(201)
    expect(res.headers['content-type']).toMatch(/^application\/json/)
    expect(res.body).toEqual(created1A)
    expect(fake.publicClasses()).toEqual([created1A])
  })

  it('normalises input (trim, NFC, case-insensitive teacher email, strip unknown keys)', async () => {
    const { app, fake } = setup()
    await request(app)
      .post('/api/classes')
      .send({
        level: ' Primary 1 ',
        name: '  Café ',
        teacherEmail: '  TeacherMary@GMAIL.com ',
        formTeacher: { name: 'Hacker' },
        id: 9,
      })
      .expect(201, { level: 'Primary 1', name: 'Café', formTeacher: { name: 'Mary' } })
    expect(fake.classes).toEqual([{ level: 'Primary 1', name: 'Café', formTeacherId: 1 }])
  })

  it.each<[string, Record<string, unknown>, string]>([
    ['level missing', { level: undefined }, 'level: Required'],
    ['level not a string', { level: 1 }, 'level: Must be a string'],
    ['level lower-case', { level: 'primary 1' }, `level: ${LEVEL_MSG}`],
    ['level out of range', { level: 'Primary 7' }, `level: ${LEVEL_MSG}`],
    ['level without number', { level: 'Primary' }, `level: ${LEVEL_MSG}`],
    ['level empty', { level: '' }, `level: ${LEVEL_MSG}`],
    ['name missing', { name: undefined }, 'name: Required'],
    ['name not a string', { name: null }, 'name: Must be a string'],
    ['name blank', { name: '  ' }, 'name: Must not be empty'],
    ['name too long', { name: 'a'.repeat(101) }, 'name: Must be at most 100 characters'],
    ['name with NUL', { name: 'Class\u00001A' }, `name: ${CONTROL_MSG}`],
    ['name zero-width only', { name: '​' }, `name: ${CONTROL_MSG}`],
    ['teacherEmail missing', { teacherEmail: undefined }, 'teacherEmail: Required'],
    ['teacherEmail not a string', { teacherEmail: ['a@b.co'] }, 'teacherEmail: Must be a string'],
    ['teacherEmail invalid', { teacherEmail: 'nope' }, 'teacherEmail: Invalid email address'],
    [
      'teacherEmail too long',
      { teacherEmail: `${'a'.repeat(64)}@${'b'.repeat(186)}.com` },
      'teacherEmail: Must be at most 254 characters',
    ],
  ])('400 when %s', async (_label, patch, error) => {
    const { app, fake } = setup()
    const res = await request(app)
      .post('/api/classes')
      .send({ ...class1A, ...patch })
    expect(res.status).toBe(400)
    expect(res.body).toEqual({ error })
    expect(fake.insert).not.toHaveBeenCalled()
  })

  it('400 for an empty object (first missing field)', async () => {
    const { app } = setup()
    await request(app).post('/api/classes').send({}).expect(400, { error: 'level: Required' })
  })

  it('400 for an array body', async () => {
    const { app } = setup()
    await request(app)
      .post('/api/classes')
      .send([class1A])
      .expect(400, { error: 'Request body must be a JSON object' })
  })

  it('400 for malformed JSON', async () => {
    const { app } = setup()
    await request(app)
      .post('/api/classes')
      .set('Content-Type', 'application/json')
      .send('{"level":')
      .expect(400, { error: 'Malformed JSON body' })
  })

  it.each([undefined, 'text/plain'])('400 when Content-Type is %p', async (contentType) => {
    const { app, fake } = setup()
    const req = request(app).post('/api/classes')
    if (contentType) req.set('Content-Type', contentType).send(JSON.stringify(class1A))
    await req.expect(400, { error: 'Content-Type must be application/json' })
    expect(fake.insert).not.toHaveBeenCalled()
  })

  it('413 when the body exceeds 10 kB', async () => {
    const { app } = setup()
    await request(app)
      .post('/api/classes')
      .send({ ...class1A, padding: 'x'.repeat(11 * 1024) })
      .expect(413, { error: 'Request body too large' })
  })

  it('400 "No teacher with email …" (normalised) for an unknown teacher', async () => {
    const { app, fake } = setup()
    await request(app)
      .post('/api/classes')
      .send({ ...class1A, teacherEmail: ' Nobody@Example.com ' })
      .expect(400, { error: 'No teacher with email nobody@example.com' })
    expect(fake.classes).toEqual([])
  })

  it('409 when the teacher is already the form teacher of another class', async () => {
    const { app, fake } = setup([class1A])
    await request(app)
      .post('/api/classes')
      .send({ level: 'Primary 3', name: 'Class 3C', teacherEmail: 'TEACHERMARY@gmail.com' })
      .expect(409, {
        error: 'Teacher teachermary@gmail.com is already the form teacher of another class',
      })
    expect(fake.classes).toHaveLength(1)
  })

  it('409 when the same class name already exists in that level', async () => {
    const { app, fake } = setup([class1A])
    await request(app)
      .post('/api/classes')
      .send({ ...class1A, teacherEmail: john.email })
      .expect(409, { error: 'Class Class 1A in Primary 1 already exists' })
    expect(fake.classes).toHaveLength(1)
  })

  it('allows the same class name in a different level', async () => {
    const { app } = setup([class1A])
    await request(app)
      .post('/api/classes')
      .send({ ...class1A, level: 'Primary 2', teacherEmail: john.email })
      .expect(201, { level: 'Primary 2', name: 'Class 1A', formTeacher: { name: 'John' } })
  })

  it('500 without leaking details on an unexpected DB error', async () => {
    const { app, fake } = setup()
    fake.failNextInsert(
      pgDriverError('42P01', { params: ['Primary 1', 'Class 1A', 'teachermary@gmail.com'] }),
    )
    const res = await request(app).post('/api/classes').send(class1A)
    expect(res.status).toBe(500)
    expect(res.body).toEqual({ error: 'Internal server error' })
    expect(res.text).not.toMatch(/teachermary|insert|42P01/i)
  })

  it('500 when INSERT ... RETURNING yields no row', async () => {
    const { app, fake } = setup()
    fake.returnNothingNext()
    await request(app)
      .post('/api/classes')
      .send(class1A)
      .expect(500, { error: 'Internal server error' })
  })

  it('invalidates the cached list only after a successful create', async () => {
    const { app, redis } = setup([class1A])
    await request(app).get('/api/classes').expect(200)
    await flush()
    expect(redis.store.has(CLASSES_LIST_CACHE_KEY)).toBe(true)

    await request(app).post('/api/classes').send(class1A).expect(409)
    expect(redis.del).not.toHaveBeenCalled()

    await request(app).post('/api/classes').send(class2B).expect(201)
    expect(redis.store.has(CLASSES_LIST_CACHE_KEY)).toBe(false)
    await request(app)
      .get('/api/classes')
      .expect(200, { data: [created1A, created2B] })
  })

  it('invalidates GET /api/teachers?available=true after a successful create', async () => {
    const { app, redis } = setup()
    await request(app)
      .get('/api/teachers?available=true')
      .expect(200, { data: [mary, john] })
    await flush()
    expect(redis.store.has(TEACHERS_AVAILABLE_CACHE_KEY)).toBe(true)

    await request(app).post('/api/classes').send(class1A).expect(201)
    expect(redis.store.has(TEACHERS_AVAILABLE_CACHE_KEY)).toBe(false)
    await request(app)
      .get('/api/teachers?available=true')
      .expect(200, { data: [john] })
    // The full list is unchanged and still lists the new form teacher.
    await request(app)
      .get('/api/teachers')
      .expect(200, { data: [mary, john] })
  })
})

describe('GET /api/classes', () => {
  it('200 { data: [] } with Content-Type application/json when empty', async () => {
    const { app } = setup()
    const res = await request(app).get('/api/classes').expect(200)
    expect(res.headers['content-type']).toMatch(/^application\/json(;|$)/)
    expect(res.body).toEqual({ data: [] })
  })

  it('200 { data: [{ level, name, formTeacher: { name } }] } in creation order', async () => {
    const { app } = setup()
    await request(app).post('/api/classes').send(class2B).expect(201)
    await request(app).post('/api/classes').send(class1A).expect(201)
    const res = await request(app).get('/api/classes').expect(200)
    expect(res.body).toEqual({ data: [created2B, created1A] })
    expect(JSON.parse(res.text)).toEqual(res.body)
  })

  it('serves the second request from cache, not the DB', async () => {
    const { app, fake, redis } = setup([class1A])
    await request(app)
      .get('/api/classes')
      .expect(200, { data: [created1A] })
    await flush()
    fake.classes.push({ level: 'Primary 2', name: 'Class 2B', formTeacherId: 2 })
    const res = await request(app).get('/api/classes').expect(200)
    expect(res.body).toEqual({ data: [created1A] })
    expect(res.headers['content-type']).toMatch(/^application\/json(;|$)/)
    expect(redis.store.get(CLASSES_LIST_CACHE_KEY)).toBe(JSON.stringify({ data: [created1A] }))
  })

  it('falls back to the DB when Redis is down', async () => {
    const { app, redis } = setup([class1A])
    redis.get.mockRejectedValueOnce(new Error('redis down'))
    await request(app)
      .get('/api/classes')
      .expect(200, { data: [created1A] })
  })

  it('500 { error } when the DB query fails', async () => {
    const { app, fake } = setup()
    fake.failNextSelect(new Error('connection terminated'))
    await request(app).get('/api/classes').expect(500, { error: 'Internal server error' })
  })
})
