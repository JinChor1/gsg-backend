import type { Redis } from 'ioredis'
import { pino } from 'pino'
import { createCache } from './cache.js'
import { createFakeRedis } from '../test/test-app.js'

const logger = pino({ level: 'silent' })

describe('cache.getOrSet', () => {
  it('loads on miss and serves from cache on hit', async () => {
    const redis = createFakeRedis()
    const cache = createCache(redis as unknown as Redis, logger, 60)
    const load = jest.fn(async () => ({ data: [1] }))

    await expect(cache.getOrSet('k', load)).resolves.toEqual({ data: [1] })
    await new Promise((r) => setImmediate(r)) // let the fire-and-forget write settle
    await expect(cache.getOrSet('k', load)).resolves.toEqual({ data: [1] })
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('falls back to the loader when Redis errors', async () => {
    const redis = createFakeRedis()
    redis.get.mockRejectedValueOnce(new Error('redis down'))
    const cache = createCache(redis as unknown as Redis, logger, 60)
    await expect(cache.getOrSet('k', async () => 'fresh')).resolves.toBe('fresh')
  })
})

describe('cache.invalidate', () => {
  it('deletes keys and swallows Redis errors', async () => {
    const redis = createFakeRedis()
    redis.store.set('a', '1')
    const cache = createCache(redis as unknown as Redis, logger, 60)
    await cache.invalidate('a')
    expect(redis.store.has('a')).toBe(false)
    redis.del.mockRejectedValueOnce(new Error('down'))
    await expect(cache.invalidate('b')).resolves.toBeUndefined()
    await expect(cache.invalidate()).resolves.toBeUndefined()
  })

  it('does not write when ttl is 0', async () => {
    const redis = createFakeRedis()
    const cache = createCache(redis as unknown as Redis, logger, 0)
    await cache.getOrSet('k', async () => 1)
    expect(redis.set).not.toHaveBeenCalled()
  })
})
