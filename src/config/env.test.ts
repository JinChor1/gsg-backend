import { loadEnv } from './env.js'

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
