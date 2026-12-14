import express from 'express'
import request from 'supertest'
import { errorHandler } from './error-handler.js'
import { requireJson } from './require-json.js'

const app = express()
app.post('/echo', requireJson, express.json(), (req, res) => {
  res.json({ ok: true, body: req.body as unknown })
})
app.use(errorHandler)

const REJECTED = { error: 'Content-Type must be application/json' }

describe('requireJson', () => {
  it.each([
    'application/json',
    'application/json; charset=utf-8',
    'Application/JSON',
    ' application/json ;charset=UTF-8',
  ])('accepts %p', async (contentType) => {
    await request(app)
      .post('/echo')
      .set('Content-Type', contentType)
      .send('{"a":1}')
      .expect(200, { ok: true, body: { a: 1 } })
  })

  it.each([
    'text/plain',
    'application/x-www-form-urlencoded',
    'multipart/form-data; boundary=x',
    'application/jsonp',
    'application/vnd.api+json',
    'application/json-patch+json',
  ])('rejects %p with 400', async (contentType) => {
    await request(app)
      .post('/echo')
      .set('Content-Type', contentType)
      .send('{"a":1}')
      .expect(400, REJECTED)
  })

  it('rejects a request without Content-Type', async () => {
    await request(app).post('/echo').expect(400, REJECTED)
  })
})
