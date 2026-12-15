import request from 'supertest'
import { createFakeDb, pgDriverError } from '../../test/fake-db.js'
import { buildTestApp, createFakeRedis } from '../../test/test-app.js'
import type { Teacher } from './teachers.schema.js'
import { TEACHERS_AVAILABLE_CACHE_KEY, TEACHERS_LIST_CACHE_KEY } from './teachers.service.js'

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

const CONTACT_MSG = 'Must be an 8-digit Singapore number starting with 6, 8 or 9'
const SUBJECT_MSG =
  'Must be one of English Language, Mother Tongue Language, Mathematics, Science, Art, Music, ' +
  'Physical Education, Social Studies, Character and Citizenship Education'
const flush = () => new Promise((r) => setImmediate(r)) // let fire-and-forget cache writes settle

const ken: Teacher = {
  name: 'Ken',
  subject: 'Mother Tongue Language',
  email: 'teacherken@gmail.com',
  contactNumber: '61824191',
}

type ClassSeed = { level: string; name: string; teacherEmail: string }

function setup(initial: Teacher[] = [], classes: ClassSeed[] = []) {
  const fake = createFakeDb(initial, classes)
  const redis = createFakeRedis()
  const { app } = buildTestApp({ db: fake.db, redis: redis as never })
  return { app, fake, redis }
}

describe('POST /api/teachers', () => {
  it('201 with exactly { name, subject, email, contactNumber }', async () => {
    const { app, fake } = setup()
    const res = await request(app).post('/api/teachers').send(mary)
    expect(res.status).toBe(201)
    expect(res.headers['content-type']).toMatch(/^application\/json/)
    expect(res.body).toEqual(mary)
    expect(fake.teachers).toEqual([mary])
  })

  it('normalises input (trim, lower-case email, strip unknown keys)', async () => {
    const { app, fake } = setup()
    const res = await request(app)
      .post('/api/teachers')
      .send({
        name: '  Mary ',
        subject: ' Mathematics ',
        email: ' TeacherMary@Gmail.COM ',
        contactNumber: ' 68129414 ',
        id: 7,
        isAdmin: true,
      })
      .expect(201)
    expect(res.body).toEqual(mary)
    expect(fake.teachers).toEqual([mary])
  })

  it('accepts application/json; charset=utf-8', async () => {
    const { app } = setup()
    await request(app)
      .post('/api/teachers')
      .set('Content-Type', 'application/json; charset=utf-8')
      .send(JSON.stringify(mary))
      .expect(201, mary)
  })

  it.each<[string, Record<string, unknown>, string]>([
    ['name missing', { name: undefined }, 'name: Required'],
    ['name not a string', { name: 42 }, 'name: Must be a string'],
    ['name null', { name: null }, 'name: Must be a string'],
    ['name blank', { name: '   ' }, 'name: Must not be empty'],
    ['name too long', { name: 'a'.repeat(101) }, 'name: Must be at most 100 characters'],
    ['subject missing', { subject: undefined }, 'subject: Required'],
    ['subject not a string', { subject: ['Maths'] }, 'subject: Must be a string'],
    ['subject blank', { subject: '' }, `subject: ${SUBJECT_MSG}`],
    ['subject not in the list', { subject: 'English' }, `subject: ${SUBJECT_MSG}`],
    ['subject wrong case', { subject: 'mathematics' }, `subject: ${SUBJECT_MSG}`],
    ['email missing', { email: undefined }, 'email: Required'],
    ['email not a string', { email: true }, 'email: Must be a string'],
    ['email invalid', { email: 'nope' }, 'email: Invalid email address'],
    ['email blank', { email: '' }, 'email: Invalid email address'],
    [
      'email too long',
      { email: `${'a'.repeat(64)}@${'b'.repeat(186)}.com` },
      'email: Must be at most 254 characters',
    ],
    ['contactNumber missing', { contactNumber: undefined }, 'contactNumber: Required'],
    ['contactNumber a number', { contactNumber: 68129414 }, 'contactNumber: Must be a string'],
    ['contactNumber bad prefix', { contactNumber: '58129414' }, `contactNumber: ${CONTACT_MSG}`],
    ['contactNumber too short', { contactNumber: '6812941' }, `contactNumber: ${CONTACT_MSG}`],
    ['contactNumber too long', { contactNumber: '681294145' }, `contactNumber: ${CONTACT_MSG}`],
    ['contactNumber with dash', { contactNumber: '6812-9414' }, `contactNumber: ${CONTACT_MSG}`],
    ['contactNumber with +65', { contactNumber: '+6568129414' }, `contactNumber: ${CONTACT_MSG}`],
  ])('400 when %s', async (_label, patch, error) => {
    const { app, fake } = setup()
    const res = await request(app)
      .post('/api/teachers')
      .send({ ...mary, ...patch })
    expect(res.status).toBe(400)
    expect(res.body).toEqual({ error })
    expect(fake.insert).not.toHaveBeenCalled()
  })

  it('400 for an empty object body (first missing field)', async () => {
    const { app } = setup()
    await request(app).post('/api/teachers').send({}).expect(400, { error: 'name: Required' })
  })

  it('400 when the body is empty but declared as JSON', async () => {
    const { app, fake } = setup()
    // express.json() turns an empty JSON body into {}, so the first field is reported.
    await request(app)
      .post('/api/teachers')
      .set('Content-Type', 'application/json')
      .send('')
      .expect(400, { error: 'name: Required' })
    expect(fake.insert).not.toHaveBeenCalled()
  })

  it.each([[[]], [[mary]]])('400 when the body is an array (%p)', async (body) => {
    const { app } = setup()
    await request(app)
      .post('/api/teachers')
      .send(body)
      .expect(400, { error: 'Request body must be a JSON object' })
  })

  it.each(['null', '"Mary"', '42'])(
    '400 when the body is a JSON primitive %s (strict parser)',
    async (raw) => {
      const { app } = setup()
      await request(app)
        .post('/api/teachers')
        .set('Content-Type', 'application/json')
        .send(raw)
        .expect(400, { error: 'Malformed JSON body' })
    },
  )

  it('400 on malformed JSON', async () => {
    const { app } = setup()
    await request(app)
      .post('/api/teachers')
      .set('Content-Type', 'application/json')
      .send('{"name": "Mary",')
      .expect(400, { error: 'Malformed JSON body' })
  })

  it('415 when the JSON charset is not supported', async () => {
    const { app, fake } = setup()
    await request(app)
      .post('/api/teachers')
      .set('Content-Type', 'application/json; charset=latin1')
      .send(JSON.stringify(mary))
      .expect(415, { error: 'Unsupported charset' })
    expect(fake.insert).not.toHaveBeenCalled()
  })

  it.each([
    ['NUL', 'Ma\u0000ry'],
    ['newline', 'Ma\nry'],
    ['zero-width space only', '\u200B'],
    ['RTL override', 'Mary\u202E'],
  ])('400 and no insert when the name contains a %s', async (_label, name) => {
    const { app, fake } = setup()
    await request(app)
      .post('/api/teachers')
      .send({ ...mary, name })
      .expect(400, { error: 'name: Must not contain control or invisible characters' })
    expect(fake.insert).not.toHaveBeenCalled()
  })

  it('stores and returns NFC-normalised names', async () => {
    const { app, fake } = setup()
    await request(app)
      .post('/api/teachers')
      .send({ ...mary, name: 'Jose\u0301' })
      .expect(201, { ...mary, name: 'Jos\u00e9' })
    expect(fake.teachers[0]?.name).toBe('Jos\u00e9')
  })

  it.each([
    [
      'top-level',
      Object.assign(new Error('invalid byte sequence for encoding "UTF8"'), { code: '22021' }),
    ],
    ['in .cause (DrizzleQueryError)', pgDriverError('22021', { params: ['secret@example.com'] })],
    ['value too long, in .cause', pgDriverError('22001')],
  ])('400 "Request contains invalid data" for a class-22 SQLSTATE (%s)', async (_label, err) => {
    const { app, fake } = setup()
    fake.failNextInsert(err)
    const res = await request(app).post('/api/teachers').send(mary)
    expect(res.status).toBe(400)
    expect(res.body).toEqual({ error: 'Request contains invalid data' })
    expect(res.text).not.toMatch(/secret|insert|UTF8/i)
  })

  it('400 when Content-Type is missing', async () => {
    const { app, fake } = setup()
    await request(app)
      .post('/api/teachers')
      .expect(400, { error: 'Content-Type must be application/json' })
    expect(fake.insert).not.toHaveBeenCalled()
  })

  it('400 when Content-Type is text/plain', async () => {
    const { app, fake } = setup()
    await request(app)
      .post('/api/teachers')
      .set('Content-Type', 'text/plain')
      .send(JSON.stringify(mary))
      .expect(400, { error: 'Content-Type must be application/json' })
    expect(fake.insert).not.toHaveBeenCalled()
  })

  it('400 when sent as a form (urlencoded)', async () => {
    const { app } = setup()
    await request(app)
      .post('/api/teachers')
      .type('form')
      .send(mary)
      .expect(400, { error: 'Content-Type must be application/json' })
  })

  it('413 { error } when the body exceeds the 10 kB limit', async () => {
    const { app } = setup()
    await request(app)
      .post('/api/teachers')
      .send({ ...mary, padding: 'x'.repeat(11 * 1024) })
      .expect(413, { error: 'Request body too large' })
  })

  it('409 when the email already exists (case-insensitive via normalisation)', async () => {
    const { app, fake } = setup([mary])
    const res = await request(app)
      .post('/api/teachers')
      .send({ ...john, email: 'TeacherMary@Gmail.com' })
    expect(res.status).toBe(409)
    expect(res.body).toEqual({ error: 'A teacher with email teachermary@gmail.com already exists' })
    expect(fake.teachers).toHaveLength(1)
  })

  it('500 { error: "Internal server error" } on an unexpected DB error, without leaking it', async () => {
    const { app, fake } = setup()
    fake.failNextInsert(
      Object.assign(new Error('relation "teachers" does not exist; password=secret'), {
        code: '42P01',
      }),
    )
    const res = await request(app).post('/api/teachers').send(mary)
    expect(res.status).toBe(500)
    expect(res.body).toEqual({ error: 'Internal server error' })
    expect(res.text).not.toMatch(/teachers|secret|stack/i)
  })

  it('500 when INSERT ... RETURNING yields no row', async () => {
    const { app, fake } = setup()
    fake.returnNothingNext()
    await request(app)
      .post('/api/teachers')
      .send(mary)
      .expect(500, { error: 'Internal server error' })
  })

  it('invalidates the cached list after a successful create', async () => {
    const { app, redis } = setup()
    await request(app).get('/api/teachers').expect(200)
    await flush()
    expect(redis.store.has(TEACHERS_LIST_CACHE_KEY)).toBe(true)

    await request(app).post('/api/teachers').send(mary).expect(201)
    expect(redis.del).toHaveBeenCalledWith(TEACHERS_LIST_CACHE_KEY, TEACHERS_AVAILABLE_CACHE_KEY)
    expect(redis.store.has(TEACHERS_LIST_CACHE_KEY)).toBe(false)

    await request(app)
      .get('/api/teachers')
      .expect(200, { data: [mary] })
  })

  it('does not invalidate the cache when the create fails', async () => {
    const { app, redis } = setup([mary])
    await request(app).post('/api/teachers').send(mary).expect(409)
    expect(redis.del).not.toHaveBeenCalled()
  })
})

describe('GET /api/teachers', () => {
  it('200 { data: [] } when there are no teachers', async () => {
    const { app } = setup()
    const res = await request(app).get('/api/teachers').expect(200)
    expect(res.body).toEqual({ data: [] })
  })

  it('200 { data } with exactly the public fields, in insertion order', async () => {
    const { app } = setup()
    await request(app).post('/api/teachers').send(mary).expect(201)
    await request(app).post('/api/teachers').send(john).expect(201)
    const res = await request(app).get('/api/teachers').expect(200)
    expect(res.body).toEqual({ data: [mary, john] })
  })

  it('responds with Content-Type application/json and a { data } body', async () => {
    const { app } = setup([mary])
    const res = await request(app).get('/api/teachers').expect(200)
    expect(res.headers['content-type']).toMatch(/^application\/json(;|$)/)
    expect(JSON.parse(res.text)).toEqual({ data: [mary] })
    expect(res.body).toEqual({ data: [mary] })
  })

  it('serves the cached body with the same Content-Type', async () => {
    const { app } = setup([mary])
    await request(app).get('/api/teachers').expect(200)
    await flush()
    const res = await request(app).get('/api/teachers').expect(200)
    expect(res.headers['content-type']).toMatch(/^application\/json(;|$)/)
    expect(res.body).toEqual({ data: [mary] })
  })

  it('selects only public columns', async () => {
    const { app, fake } = setup([mary])
    await request(app).get('/api/teachers').expect(200)
    expect(Object.keys(fake.select.mock.calls[0]?.[0] as object).sort()).toEqual([
      'contactNumber',
      'email',
      'name',
      'subject',
    ])
  })

  it('serves the second request from cache, not the DB', async () => {
    const { app, fake, redis } = setup([mary])
    await request(app)
      .get('/api/teachers')
      .expect(200, { data: [mary] })
    await flush()
    // Change the DB behind the cache's back: the cached body must still be served.
    fake.teachers.push(john)
    await request(app)
      .get('/api/teachers')
      .expect(200, { data: [mary] })
    expect(redis.store.get(TEACHERS_LIST_CACHE_KEY)).toBe(JSON.stringify({ data: [mary] }))
  })

  it('falls back to the DB when Redis is down (fail-open)', async () => {
    const { app, redis } = setup([mary])
    redis.get.mockRejectedValueOnce(new Error('redis down'))
    await request(app)
      .get('/api/teachers')
      .expect(200, { data: [mary] })
  })

  it('500 { error } when the DB query fails', async () => {
    const { app, fake } = setup()
    fake.failNextSelect(new Error('connection terminated'))
    await request(app).get('/api/teachers').expect(500, { error: 'Internal server error' })
  })
})

describe('GET /api/teachers?available=…', () => {
  /** Mary is form teacher of Class 1A; John and Ken have no class. */
  const withClass = () =>
    setup([mary, john, ken], [{ level: 'Primary 1', name: 'Class 1A', teacherEmail: mary.email }])

  it('available=true → 200 { data } without form teachers, same item shape and order', async () => {
    const { app } = withClass()
    const res = await request(app).get('/api/teachers?available=true').expect(200)
    expect(res.headers['content-type']).toMatch(/^application\/json(;|$)/)
    expect(res.body).toEqual({ data: [john, ken] })
  })

  it.each(['/api/teachers', '/api/teachers?available=false', '/api/teachers?foo=bar'])(
    '%s → all teachers (unchanged contract)',
    async (url) => {
      const { app } = withClass()
      await request(app)
        .get(url)
        .expect(200, { data: [mary, john, ken] })
    },
  )

  it('available=true → { data: [] } when every teacher is a form teacher', async () => {
    const { app } = setup(
      [mary, john],
      [
        { level: 'Primary 1', name: 'Class 1A', teacherEmail: mary.email },
        { level: 'Primary 2', name: 'Class 2B', teacherEmail: john.email },
      ],
    )
    await request(app).get('/api/teachers?available=true').expect(200, { data: [] })
  })

  it('available=true → { data: [] } when there are no teachers', async () => {
    const { app } = setup()
    await request(app).get('/api/teachers?available=true').expect(200, { data: [] })
  })

  it.each([
    ['empty', 'available='],
    ['upper case', 'available=TRUE'],
    ['numeric', 'available=1'],
    ['word', 'available=yes'],
    ['repeated', 'available=true&available=true'],
  ])('400 when available is %s (%s), without querying the DB', async (_label, qs) => {
    const { app, fake, redis } = withClass()
    await request(app)
      .get(`/api/teachers?${qs}`)
      .expect(400, { error: 'available: Must be true or false' })
    expect(fake.select).not.toHaveBeenCalled()
    expect(redis.get).not.toHaveBeenCalled()
  })

  it('selects only public columns', async () => {
    const { app, fake } = withClass()
    await request(app).get('/api/teachers?available=true').expect(200)
    expect(Object.keys(fake.select.mock.calls[0]?.[0] as object).sort()).toEqual([
      'contactNumber',
      'email',
      'name',
      'subject',
    ])
  })

  it('caches each variant under its own key', async () => {
    const { app, redis } = withClass()
    await request(app).get('/api/teachers?available=true').expect(200)
    await request(app).get('/api/teachers').expect(200)
    await flush()
    expect(redis.store.get(TEACHERS_AVAILABLE_CACHE_KEY)).toBe(
      JSON.stringify({ data: [john, ken] }),
    )
    expect(redis.store.get(TEACHERS_LIST_CACHE_KEY)).toBe(
      JSON.stringify({ data: [mary, john, ken] }),
    )
  })

  it('serves the second request from cache, not the DB', async () => {
    const { app, fake } = withClass()
    await request(app).get('/api/teachers?available=true').expect(200)
    await flush()
    fake.teachers.push({ ...mary, email: 'behind@example.com' })
    await request(app)
      .get('/api/teachers?available=true')
      .expect(200, { data: [john, ken] })
  })

  it('invalidates after POST /api/teachers (a new teacher is available)', async () => {
    const { app, redis } = withClass()
    await request(app).get('/api/teachers?available=true').expect(200)
    await flush()
    const lee = { ...john, name: 'Lee', email: 'lee@example.com' }
    await request(app).post('/api/teachers').send(lee).expect(201)
    expect(redis.store.has(TEACHERS_AVAILABLE_CACHE_KEY)).toBe(false)
    await request(app)
      .get('/api/teachers?available=true')
      .expect(200, { data: [john, ken, lee] })
  })

  it('invalidates after POST /api/classes (the form teacher is no longer available)', async () => {
    const { app } = withClass()
    await request(app)
      .get('/api/teachers?available=true')
      .expect(200, { data: [john, ken] })
    await flush()
    await request(app)
      .post('/api/classes')
      .send({ level: 'Primary 2', name: 'Class 2B', teacherEmail: ken.email })
      .expect(201)
    await request(app)
      .get('/api/teachers?available=true')
      .expect(200, { data: [john] })
  })

  it('answers 304 to a matching If-None-Match', async () => {
    const { app } = withClass()
    const first = await request(app).get('/api/teachers?available=true').expect(200)
    await request(app)
      .get('/api/teachers?available=true')
      .set('If-None-Match', first.headers.etag!)
      .expect(304)
  })

  it('500 { error } when the DB query fails', async () => {
    const { app, fake } = withClass()
    fake.failNextSelect(new Error('connection terminated'))
    await request(app)
      .get('/api/teachers?available=true')
      .expect(500, { error: 'Internal server error' })
  })
})
