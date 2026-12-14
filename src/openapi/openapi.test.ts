import { readFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import net from 'node:net'
import path from 'node:path'
import request from 'supertest'
import { RATE_LIMIT_MESSAGE } from '../app.js'
import type { Database } from '../db/client.js'
import { CLASS_LEVELS, createClassBody } from '../modules/classes/classes.schema.js'
import {
  SG_CONTACT_NUMBER,
  SUBJECTS,
  createTeacherBody,
  listTeachersQuery,
} from '../modules/teachers/teachers.schema.js'
import { createFakeDb, pgDriverError } from '../test/fake-db.js'
import { buildTestApp } from '../test/test-app.js'
import { AVAILABLE_ERROR, buildOpenApiDocument, CLASS_1A, CLASS_2B, KEN, MARY } from './openapi.js'

type Json = Record<string, unknown>

const repoRoot = path.resolve(__dirname, '..', '..')
const doc = JSON.parse(JSON.stringify(buildOpenApiDocument())) as Json & {
  paths: Record<string, Record<string, Json>>
  components: { schemas: Record<string, Json>; responses: Record<string, Json> }
}
const METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const

const operations = Object.entries(doc.paths).flatMap(([route, item]) =>
  METHODS.filter((m) => item[m]).map((m) => ({ route, method: m, op: item[m] as Json })),
)

/** Resolves a local `#/...` JSON pointer in the document. */
function resolvePointer(ref: string): unknown {
  if (!ref.startsWith('#/')) return undefined
  return ref
    .slice(2)
    .split('/')
    .map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~'))
    .reduce<unknown>((node, key) => (node as Json | undefined)?.[key], doc)
}

function collectRefs(node: unknown, out: string[] = []): string[] {
  if (Array.isArray(node)) node.forEach((n) => collectRefs(n, out))
  else if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) {
      if (k === '$ref' && typeof v === 'string') out.push(v)
      else collectRefs(v, out)
    }
  }
  return out
}

const deref = (node: Json): Json =>
  typeof node.$ref === 'string' ? (resolvePointer(node.$ref) as Json) : node

const operation = (route: string, method: string) => (doc.paths[route] ?? {})[method] as Json

const responsesOf = (route: string, method: string) =>
  Object.entries(operation(route, method).responses as Record<string, Json>).map(
    ([status, r]) => [status, deref(r)] as const,
  )

const examplesOf = (holder: Json): Record<string, { value: unknown }> =>
  ((holder.content as Json | undefined)?.['application/json'] as Json | undefined)
    ?.examples as Record<string, { value: unknown }>

/** The response example named `key` of an operation, with its status. */
function responseExample(route: string, method: string, key: string) {
  const found = responsesOf(route, method).flatMap(([status, r]) => {
    const ex = examplesOf(r)?.[key]
    return ex ? [{ status: Number(status), body: ex.value }] : []
  })
  expect(found).toHaveLength(1)
  return found[0] as { status: number; body: unknown }
}

const requestExamples = (route: string) =>
  Object.entries(examplesOf(operation(route, 'post').requestBody as Json))

/**
 * POST without Content-Length or Transfer-Encoding (supertest always sends
 * `Content-Length: 0`, which body-parser turns into `{}`), over a raw socket.
 */
async function postWithoutBody(app: ReturnType<typeof buildTestApp>['app'], route: string) {
  const server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  try {
    const raw = await new Promise<string>((resolve, reject) => {
      const socket = net.connect((server.address() as AddressInfo).port, '127.0.0.1', () => {
        socket.write(
          `POST ${route} HTTP/1.1\r\nHost: localhost\r\n` +
            'Content-Type: application/json\r\nConnection: close\r\n\r\n',
        )
      })
      let data = ''
      socket.setEncoding('utf8')
      socket.on('data', (chunk: string) => (data += chunk))
      socket.on('end', () => resolve(data))
      socket.on('error', reject)
    })
    const [head = '', body = ''] = raw.split('\r\n\r\n')
    return { status: Number(head.split(' ')[1]), body: JSON.parse(body) as unknown }
  } finally {
    server.close()
  }
}

const schema = (name: string) => doc.components.schemas[name] as Json
const prop = (name: string, field: string) => (schema(name).properties as Json)[field] as Json

describe('OpenAPI document — structure', () => {
  it('is OpenAPI 3.1 with the package version', () => {
    const pkg = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8')) as Json
    expect(doc.openapi).toBe('3.1.0')
    expect(doc.info).toMatchObject({ title: 'GSG School Admin API', version: pkg.version })
    expect(doc.servers).toEqual([expect.objectContaining({ url: 'http://localhost:3000' })])
  })

  it('documents exactly the routes the app serves', () => {
    expect(operations.map(({ route, method }) => `${method.toUpperCase()} ${route}`)).toEqual([
      'GET /api/teachers',
      'POST /api/teachers',
      'GET /api/classes',
      'POST /api/classes',
      'GET /health/live',
      'GET /health/ready',
    ])
  })

  it('has the expected component schemas and no leftover JSON Schema ids', () => {
    expect(Object.keys(doc.components.schemas).sort()).toEqual(
      [
        'Class',
        'ClassList',
        'CreateClassRequest',
        'CreateTeacherRequest',
        'Error',
        'LiveStatus',
        'ReadyStatus',
        'Teacher',
        'TeacherList',
      ].sort(),
    )
    const text = JSON.stringify(doc)
    expect(text).not.toMatch(/"\$schema"|"\$id"|__shared/)
  })

  it('resolves every $ref', () => {
    const refs = collectRefs(doc)
    expect(refs.length).toBeGreaterThan(0)
    for (const ref of refs) expect([ref, resolvePointer(ref)]).toEqual([ref, expect.anything()])
  })

  it.each(operations.map((o) => [`${o.method.toUpperCase()} ${o.route}`, o] as const))(
    '%s has a unique operationId, a tag, a 2xx and error responses with examples',
    (_name, { route, method, op }) => {
      expect(op.operationId).toEqual(expect.any(String))
      expect(op.tags).toHaveLength(1)
      const statuses = responsesOf(route, method).map(([s]) => Number(s))
      expect(statuses.some((s) => s >= 200 && s < 300)).toBe(true)
      // Liveness has no failure mode: it answers whenever the process does.
      if (route !== '/health/live') expect(statuses.some((s) => s >= 400)).toBe(true)
      if (route.startsWith('/api/')) expect(statuses).toEqual(expect.arrayContaining([429, 500]))
      for (const [status, r] of responsesOf(route, method)) {
        expect(r.description).toEqual(expect.any(String))
        if (Number(status) !== 304) expect(Object.keys(examplesOf(r) ?? {})).not.toHaveLength(0)
      }
    },
  )

  it('uses unique operationIds', () => {
    const ids = operations.map((o) => o.op.operationId)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('documents the rate limiter message used by the app', () => {
    expect(examplesOf(doc.components.responses.TooManyRequests as Json)).toEqual({
      rateLimited: expect.objectContaining({ value: { error: RATE_LIMIT_MESSAGE } }),
    })
  })
})

describe('OpenAPI document — schemas reflect the Zod rules', () => {
  it('CreateTeacherRequest', () => {
    const s = schema('CreateTeacherRequest')
    expect(s.required).toEqual(Object.keys(createTeacherBody.shape))
    expect(s).not.toHaveProperty('additionalProperties') // unknown keys are stripped, not rejected
    expect(prop('CreateTeacherRequest', 'name')).toMatchObject({
      type: 'string',
      minLength: 1,
      maxLength: 100,
    })
    expect(prop('CreateTeacherRequest', 'subject')).toMatchObject({
      type: 'string',
      enum: [...SUBJECTS],
    })
    expect(prop('CreateTeacherRequest', 'email')).toMatchObject({
      type: 'string',
      maxLength: 254,
      format: 'email',
    })
    expect(prop('CreateTeacherRequest', 'contactNumber').pattern).toBe(SG_CONTACT_NUMBER.source)
  })

  it('CreateClassRequest', () => {
    const s = schema('CreateClassRequest')
    expect(s.required).toEqual(Object.keys(createClassBody.shape))
    expect(s).not.toHaveProperty('additionalProperties')
    expect(prop('CreateClassRequest', 'level')).toMatchObject({
      type: 'string',
      enum: [...CLASS_LEVELS],
    })
    expect(prop('CreateClassRequest', 'name')).toMatchObject({ minLength: 1, maxLength: 100 })
    expect(prop('CreateClassRequest', 'teacherEmail')).toMatchObject({
      maxLength: 254,
      format: 'email',
    })
  })

  it('describes normalisation of every request field', () => {
    for (const name of ['CreateTeacherRequest', 'CreateClassRequest']) {
      for (const field of Object.values(schema(name).properties as Record<string, Json>)) {
        expect(field.description).toMatch(/trimmed/i)
      }
    }
    expect(prop('CreateTeacherRequest', 'name').description).toMatch(/NFC/)
    expect(prop('CreateTeacherRequest', 'email').description).toMatch(/lower-cased/)
    expect(prop('CreateTeacherRequest', 'subject').description).toMatch(/case-sensitive/)
  })

  it('response schemas are strict and match the contract shapes', () => {
    expect(schema('Teacher')).toMatchObject({
      required: ['name', 'subject', 'email', 'contactNumber'],
      additionalProperties: false,
    })
    expect(schema('Class')).toMatchObject({
      required: ['level', 'name', 'formTeacher'],
      additionalProperties: false,
    })
    expect(prop('Class', 'level').enum).toEqual([...CLASS_LEVELS])
    // Not an enum: rows stored before the subject list was enforced stay readable.
    expect(prop('Teacher', 'subject')).toMatchObject({ type: 'string' })
    expect(prop('Teacher', 'subject')).not.toHaveProperty('enum')
    expect(prop('Class', 'formTeacher')).toMatchObject({ required: ['name'] })
    expect(prop('TeacherList', 'data')).toEqual({
      type: 'array',
      items: { $ref: '#/components/schemas/Teacher' },
    })
    expect(prop('ClassList', 'data')).toEqual({
      type: 'array',
      items: { $ref: '#/components/schemas/Class' },
    })
    expect(schema('Error')).toMatchObject({ required: ['error'], additionalProperties: false })
  })

  it('GET /api/teachers documents the optional available query parameter', () => {
    expect(operation('/api/teachers', 'get').parameters).toEqual([
      expect.objectContaining({
        name: 'available',
        in: 'query',
        required: false,
        schema: { type: 'string', enum: ['true', 'false'] },
        example: 'true',
      }),
    ])
    expect(listTeachersQuery.parse({ available: 'true' })).toEqual({ available: true })
    expect(operations.filter((o) => o.op.parameters).map((o) => o.op.operationId)).toEqual([
      'listTeachers',
    ])
  })

  it('component examples are the PDF data and valid request bodies', () => {
    expect(schema('CreateTeacherRequest').examples).toEqual([MARY])
    expect(createTeacherBody.parse(MARY)).toEqual(MARY)
    expect(createTeacherBody.parse(KEN)).toEqual(KEN)
    const [classExample] = schema('CreateClassRequest').examples as unknown[]
    expect(createClassBody.parse(classExample)).toEqual(classExample)
    expect(schema('TeacherList').examples).toEqual([{ data: [MARY, KEN] }])
    expect(schema('ClassList').examples).toEqual([{ data: [CLASS_1A, CLASS_2B] }])
  })
})

describe('docs/openapi.json', () => {
  it('is up to date (run `npm run docs:openapi`)', () => {
    const file = JSON.parse(readFileSync(path.join(repoRoot, 'docs', 'openapi.json'), 'utf8'))
    expect(file).toEqual(doc)
  })
})

describe('OpenAPI document — contract against the app', () => {
  /** Fake DB holding the state each documented request example assumes. */
  function seededApp(route: string, example: string) {
    if (route === '/api/teachers') {
      return buildTestApp({ db: createFakeDb(example === 'duplicateEmail' ? [MARY] : []).db })
    }
    const taken = ['teacherAlreadyFormTeacher', 'duplicateClass'].includes(example)
    const classes = taken
      ? [{ level: 'Primary 1', name: 'Class 1A', teacherEmail: MARY.email }]
      : []
    return buildTestApp({ db: createFakeDb([MARY, KEN], classes).db })
  }

  describe.each(['/api/teachers', '/api/classes'])('POST %s', (route) => {
    it.each(requestExamples(route).map(([key, ex]) => [key, ex.value] as const))(
      'request example %s → its documented response',
      async (key, value) => {
        const expected = responseExample(route, 'post', key)
        const { app } = seededApp(route, key)
        const res = await request(app)
          .post(route)
          .send(value as object)
        expect({ status: res.status, body: res.body as unknown }).toEqual(expected)
      },
    )

    const send = (app: Parameters<typeof request>[0]) =>
      request(app).post(route).set('Content-Type', 'application/json')

    it('bodyRequired → its documented response', async () => {
      const res = await postWithoutBody(buildTestApp().app, route)
      expect(res).toEqual(responseExample(route, 'post', 'bodyRequired'))
    })

    it.each<[string, (app: Parameters<typeof request>[0]) => request.Test]>([
      ['malformedJson', (app) => send(app).send('{"name":')],
      ['wrongContentType', (app) => request(app).post(route).type('text/plain').send('{}')],
      ['tooLarge', (app) => send(app).send({ name: 'x'.repeat(11 * 1024) })],
      [
        'unsupportedCharset',
        (app) => request(app).post(route).type('application/json; charset=latin1').send('{}'),
      ],
      ['unsupportedEncoding', (app) => send(app).set('Content-Encoding', 'bogus').send('{}')],
    ])('%s → its documented response', async (key, makeRequest) => {
      const expected = responseExample(route, 'post', key)
      const res = await makeRequest(buildTestApp().app)
      expect({ status: res.status, body: res.body as unknown }).toEqual(expected)
    })

    const [validKey, validBody] = requestExamples(route)[0] as [string, { value: object }]

    it.each([
      ['invalidData', pgDriverError('22001')],
      ['internalError', new Error('connection reset')],
    ])('%s (database failure) → its documented response', async (key, err) => {
      expect(validKey).toMatch(/mary|class1A/)
      const fake = createFakeDb([MARY, KEN])
      fake.failNextInsert(err)
      const res = await request(buildTestApp({ db: fake.db }).app)
        .post(route)
        .send(validBody.value)
      const expected = responseExample(route, 'post', key)
      expect({ status: res.status, body: res.body as unknown }).toEqual(expected)
    })
  })

  describe.each([
    ['/api/teachers', 'teachers'],
    ['/api/classes', 'classes'],
  ])('GET %s', (route, seededKey) => {
    const seeded = () =>
      createFakeDb(
        [MARY, KEN],
        [
          { level: 'Primary 1', name: 'Class 1A', teacherEmail: MARY.email },
          { level: 'Primary 2', name: 'Class 2B', teacherEmail: KEN.email },
        ],
      )

    it.each([
      [seededKey, seeded],
      ['empty', () => createFakeDb()],
    ])('%s example equals the real response', async (key, makeDb) => {
      const res = await request(buildTestApp({ db: makeDb().db }).app).get(route)
      expect({ status: res.status, body: res.body as unknown }).toEqual(
        responseExample(route, 'get', key),
      )
    })

    it('answers 304 to a matching If-None-Match', async () => {
      const { app } = buildTestApp({ db: seeded().db })
      const first = await request(app).get(route).expect(200)
      expect(responsesOf(route, 'get').map(([s]) => s)).toContain('304')
      await request(app).get(route).set('If-None-Match', first.headers.etag!).expect(304)
    })

    it('database failure → documented 500', async () => {
      const fake = createFakeDb()
      fake.failNextSelect(new Error('connection reset'))
      const res = await request(buildTestApp({ db: fake.db }).app).get(route)
      expect({ status: res.status, body: res.body as unknown }).toEqual(
        responseExample(route, 'get', 'internalError'),
      )
    })
  })

  describe('GET /api/teachers?available', () => {
    it('available example equals the real response (Mary is form teacher of Class 1A)', async () => {
      const fake = createFakeDb(
        [MARY, KEN],
        [{ level: 'Primary 1', name: 'Class 1A', teacherEmail: MARY.email }],
      )
      const res = await request(buildTestApp({ db: fake.db }).app).get(
        '/api/teachers?available=true',
      )
      expect({ status: res.status, body: res.body as unknown }).toEqual(
        responseExample('/api/teachers', 'get', 'available'),
      )
    })

    it('invalidAvailable → its documented response', async () => {
      const res = await request(buildTestApp({ db: createFakeDb().db }).app).get(
        '/api/teachers?available=yes',
      )
      const expected = responseExample('/api/teachers', 'get', 'invalidAvailable')
      expect(expected.body).toEqual({ error: AVAILABLE_ERROR })
      expect({ status: res.status, body: res.body as unknown }).toEqual(expected)
    })
  })

  describe('health', () => {
    it('GET /health/live → documented 200', async () => {
      const res = await request(buildTestApp().app).get('/health/live')
      expect({ status: res.status, body: res.body as unknown }).toEqual(
        responseExample('/health/live', 'get', 'ok'),
      )
    })

    it('GET /health/ready → documented 200', async () => {
      const res = await request(buildTestApp().app).get('/health/ready')
      expect({ status: res.status, body: res.body as unknown }).toEqual(
        responseExample('/health/ready', 'get', 'ready'),
      )
    })

    it('GET /health/ready with PostgreSQL down → documented 503', async () => {
      const db = { execute: jest.fn().mockRejectedValue(new Error('down')) }
      const res = await request(buildTestApp({ db: db as unknown as Database }).app).get(
        '/health/ready',
      )
      expect({ status: res.status, body: res.body as unknown }).toEqual(
        responseExample('/health/ready', 'get', 'dbDown'),
      )
    })
  })
})
