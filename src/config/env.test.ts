import { loadDbEnv, loadEnv } from './env.js'

const base = {
  DATABASE_URL: 'postgres://u:p@localhost:5432/db',
  REDIS_URL: 'redis://localhost:6379',
}

describe('loadEnv', () => {
  it('applies defaults and parses CORS_ORIGINS', () => {
    const env = loadEnv({ ...base, CORS_ORIGINS: 'http://a.com, http://b.com' })
    expect(env.PORT).toBe(3000)
    expect(env.CORS_ORIGINS).toEqual(['http://a.com', 'http://b.com'])
  })

  it('throws on missing required vars', () => {
    expect(() => loadEnv({})).toThrow(/DATABASE_URL/)
  })
})

describe('loadDbEnv', () => {
  it('needs only DATABASE_URL (no REDIS_URL)', () => {
    const env = loadDbEnv({ DATABASE_URL: base.DATABASE_URL })
    expect(env).toEqual({
      NODE_ENV: 'development',
      LOG_LEVEL: 'info',
      DATABASE_URL: base.DATABASE_URL,
    })
  })

  it('still validates DATABASE_URL', () => {
    expect(() => loadDbEnv({ DATABASE_URL: 'not a url' })).toThrow(/DATABASE_URL/)
    expect(() => loadDbEnv({})).toThrow(/DATABASE_URL/)
  })
})
