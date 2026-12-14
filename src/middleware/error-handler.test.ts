import express from 'express'
import { pino } from 'pino'
import { pinoHttp } from 'pino-http'
import request from 'supertest'
import { z } from 'zod'
import { HttpError } from '../lib/http-error.js'
import { errorHandler, notFoundHandler } from './error-handler.js'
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
      .expect(413, { error: 'Invalid request' })
  })

  it('passes valid bodies through validateBody', async () => {
    await request(appThrowing(null))
      .post('/echo')
      .send({ name: 'Mary', x: 1 })
      .expect(200, { name: 'Mary' })
  })
})
