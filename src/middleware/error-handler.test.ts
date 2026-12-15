import express from 'express'
import { pino } from 'pino'
import { pinoHttp } from 'pino-http'
import request from 'supertest'
import { z, ZodError } from 'zod'
import { HttpError } from '../lib/http-error.js'
import { DrizzleQueryError } from 'drizzle-orm'
import { Writable } from 'node:stream'
import { errorHandler, notFoundHandler, toLoggableError } from './error-handler.js'
import { validateBody } from './validate.js'

function appThrowing(err: unknown) {
  const app = express()
  app.use(pinoHttp({ logger: pino({ level: 'silent' }) }))
  app.use(express.json({ limit: '30b' }))
  app.post('/echo', validateBody(z.object({ name: z.string().min(1) })), (req, res) => {
    res.json(req.body)
  })
  app.get('/boom', () => {
    throw err
  })
  app.use(notFoundHandler)
  app.use(errorHandler)
  return app
}

describe('errorHandler', () => {
  it.each([
    [HttpError.badRequest('Bad thing'), 400, 'Bad thing'],
    [HttpError.notFound(), 404, 'Resource not found'],
    [HttpError.conflict('Already exists'), 409, 'Already exists'],
    [new Error('db password leaked'), 500, 'Internal server error'],
  ])('maps %p to %i { error }', async (err, status, message) => {
    await request(appThrowing(err)).get('/boom').expect(status, { error: message })
  })

  it('maps Zod validation errors to 400 with the field name', async () => {
    const res = await request(appThrowing(null)).post('/echo').send({ name: '' }).expect(400)
    expect(res.body.error).toMatch(/^name: /)
  })

  it('maps oversized bodies to 413 { error }', async () => {
    await request(appThrowing(null))
      .post('/echo')
      .send({ name: 'a'.repeat(50) })
      .expect(413, { error: 'Request body too large' })
  })

  it('passes valid bodies through validateBody', async () => {
    await request(appThrowing(null))
      .post('/echo')
      .send({ name: 'Mary', x: 1 })
      .expect(200, { name: 'Mary' })
  })
})

/** App whose /boom throws `err`, with pino output captured as parsed JSON lines. */
function appLogging(err: unknown) {
  const lines: Array<Record<string, unknown>> = []
  const stream = new Writable({
    write(chunk: Buffer, _enc, cb) {
      lines.push(JSON.parse(chunk.toString()) as Record<string, unknown>)
      cb()
    },
  })
  const app = express()
  app.use(pinoHttp({ logger: pino({ level: 'warn' }, stream), autoLogging: false }))
  app.get('/boom', () => {
    throw err
  })
  app.use(errorHandler)
  return { app, lines }
}

function pgError(code: string, message = `pg ${code}`) {
  return Object.assign(new Error(message), { code, constraint: 'some_constraint' })
}

function drizzleError(cause: Error, params: unknown[] = ['mary@example.com', '68129414']) {
  return new DrizzleQueryError('insert into "teachers" ("email") values ($1)', params, cause)
}

describe('errorHandler — body-parser errors', () => {
  it('maps a ZodError without issues to "Invalid request"', async () => {
    await request(appThrowing(new ZodError([])))
      .get('/boom')
      .expect(400, { error: 'Invalid request' })
  })

  it.each([
    ['entity.parse.failed', 400, 'Malformed JSON body'],
    ['entity.too.large', 413, 'Request body too large'],
    ['charset.unsupported', 415, 'Unsupported charset'],
    ['encoding.unsupported', 415, 'Unsupported content encoding'],
    ['entity.verify.failed', 403, 'Invalid request'],
    ['request.aborted', 400, 'Invalid request'],
  ])('maps type %s → %i', async (type, status, message) => {
    const err = Object.assign(new Error('raw parser detail'), { status, type })
    await request(appThrowing(err)).get('/boom').expect(status, { error: message })
  })

  it('maps a 4xx error without a type to "Invalid request"', async () => {
    const err = Object.assign(new Error('x'), { status: 400 })
    await request(appThrowing(err)).get('/boom').expect(400, { error: 'Invalid request' })
  })

  it('treats a 5xx status as unhandled', async () => {
    const err = Object.assign(new Error('x'), { status: 503, type: 'entity.too.large' })
    await request(appThrowing(err)).get('/boom').expect(500, { error: 'Internal server error' })
  })

  it('rejects an unsupported charset end-to-end with 415', async () => {
    await request(appThrowing(null))
      .post('/echo')
      .set('Content-Type', 'application/json; charset=latin1')
      .send('{"name":"Mary"}')
      .expect(415, { error: 'Unsupported charset' })
  })

  it('rejects an unsupported Content-Encoding end-to-end with 415', async () => {
    await request(appThrowing(null))
      .post('/echo')
      .set('Content-Type', 'application/json')
      .set('Content-Encoding', 'bogus')
      .send('{"name":"Mary"}')
      .expect(415, { error: 'Unsupported content encoding' })
  })
})

describe('errorHandler — Postgres data exceptions (class 22)', () => {
  it.each([
    ['top-level 22021', pgError('22021')],
    ['top-level 22001', pgError('22001')],
    ['22P02 in DrizzleQueryError.cause', drizzleError(pgError('22P02'))],
  ])('%s → 400 "Request contains invalid data", logged at warn without params', async (_l, err) => {
    const { app, lines } = appLogging(err)
    await request(app).get('/boom').expect(400, { error: 'Request contains invalid data' })
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatchObject({ level: 40, msg: 'database rejected input' })
    expect(JSON.stringify(lines[0])).not.toContain('mary@example.com')
  })

  it.each([
    ['23505 unique violation', drizzleError(pgError('23505'))],
    ['42P01 undefined table', pgError('42P01')],
    ['non-SQLSTATE code', Object.assign(new Error('x'), { code: 'ECONNREFUSED' })],
  ])('%s → 500, logged at error', async (_l, err) => {
    const { app, lines } = appLogging(err)
    await request(app).get('/boom').expect(500, { error: 'Internal server error' })
    expect(lines[0]).toMatchObject({ level: 50, msg: 'unhandled error' })
  })

  it('logs unhandled Drizzle errors without bound values', async () => {
    const { app, lines } = appLogging(drizzleError(pgError('42P01')))
    await request(app).get('/boom').expect(500)
    const logged = JSON.stringify(lines[0])
    expect(logged).not.toContain('mary@example.com')
    expect(logged).not.toContain('68129414')
    expect(lines[0]?.err).toMatchObject({
      type: 'DrizzleQueryError',
      query: 'insert into "teachers" ("email") values ($1)',
      cause: { code: '42P01' },
    })
  })
})

describe('toLoggableError', () => {
  it('reduces a DrizzleQueryError to type, query and the driver error', () => {
    const cause = pgError('23505', 'duplicate key value violates unique constraint')
    const err = drizzleError(cause)
    expect(err.message).toContain('mary@example.com') // precondition: Drizzle leaks values

    const result = toLoggableError(err)
    expect(result).toEqual({
      type: 'DrizzleQueryError',
      query: 'insert into "teachers" ("email") values ($1)',
      cause: {
        type: 'Error',
        message: 'duplicate key value violates unique constraint',
        code: '23505',
        constraint: 'some_constraint',
        stack: cause.stack,
      },
    })
    expect(result).not.toHaveProperty('params')
    expect(result).not.toHaveProperty('message')
    expect(JSON.stringify(result)).not.toContain('mary@example.com')
    expect(JSON.stringify(result)).not.toContain('68129414')
  })

  it('handles a driver error without code/constraint', () => {
    const result = toLoggableError(drizzleError(new TypeError('boom')))
    expect(result).toMatchObject({
      type: 'DrizzleQueryError',
      cause: { type: 'TypeError', message: 'boom', code: undefined, constraint: undefined },
    })
  })

  it.each<[string, unknown]>([
    ['plain Error', new Error('boom')],
    ['pg error', pgError('23505')],
    ['DrizzleQueryError without cause', new DrizzleQueryError('select 1', [])],
    ['query-shaped non-Error', { query: 'x', params: [], cause: new Error('c') }],
    [
      'Error with non-string query',
      Object.assign(new Error('x'), { query: 1, params: [], cause: new Error('c') }),
    ],
    [
      'Error with query but no params',
      Object.assign(new Error('x'), { query: 'q', cause: new Error('c') }),
    ],
    [
      'Error with non-Error cause',
      Object.assign(new Error('x'), { query: 'q', params: [], cause: 'c' }),
    ],
    ['string', 'boom'],
    ['null', null],
    ['undefined', undefined],
  ])('returns %s unchanged', (_label, err) => {
    expect(toLoggableError(err)).toBe(err)
  })
})
