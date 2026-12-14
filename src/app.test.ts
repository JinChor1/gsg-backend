import request from 'supertest'
import { buildTestApp } from './test/test-app.js'

describe('app', () => {
  it('GET /health/live returns ok', async () => {
    const { app } = buildTestApp()
    await request(app).get('/health/live').expect(200, { status: 'ok' })
  })

  it('GET /health/ready reports degraded when db is down', async () => {
    const db = { execute: jest.fn().mockRejectedValue(new Error('down')) }
    const { app } = buildTestApp({ db: db as never })
    const res = await request(app).get('/health/ready').expect(503)
    expect(res.body).toEqual({ status: 'degraded', db: false, redis: true })
  })

  it('unknown routes return { error } JSON with 404', async () => {
    const { app } = buildTestApp()
    await request(app).get('/api/nope').expect(404, { error: 'Route not found' })
  })

  it('malformed JSON returns 400 { error }', async () => {
    const { app } = buildTestApp()
    await request(app)
      .post('/api/teachers')
      .set('Content-Type', 'application/json')
      .send('{"name":')
      .expect(400, { error: 'Malformed JSON body' })
  })

  it('sets security headers and hides x-powered-by', async () => {
    const { app } = buildTestApp()
    const res = await request(app).get('/health/live')
    expect(res.headers['x-powered-by']).toBeUndefined()
    expect(res.headers['x-content-type-options']).toBe('nosniff')
  })
})
