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

const flush = () => new Promise((r) => setImmediate(r))

/** A loader whose promise is resolved manually. */
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (err: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function setup(ttl = 60) {
  const redis = createFakeRedis()
  const cache = createCache(redis as unknown as Redis, logger, ttl)
  return { redis, cache }
}

describe('cache.getOrSetRaw', () => {
  it('returns a hit as the raw stored string without loading', async () => {
    const { redis, cache } = setup()
    redis.store.set('k', '{"data":[1]}')
    const load = jest.fn(async () => 'fresh')
    await expect(cache.getOrSetRaw('k', load)).resolves.toBe('{"data":[1]}')
    expect(load).not.toHaveBeenCalled()
  })

  it('on a miss stores the loaded string as-is with the default TTL', async () => {
    const { redis, cache } = setup(60)
    await expect(cache.getOrSetRaw('k', async () => 'not json')).resolves.toBe('not json')
    expect(redis.set).toHaveBeenCalledWith('k', 'not json', 'EX', 60)
    expect(redis.store.get('k')).toBe('not json')
  })

  it('uses an explicit TTL when given', async () => {
    const { redis, cache } = setup(60)
    await cache.getOrSetRaw('k', async () => 'v', 5)
    expect(redis.set).toHaveBeenCalledWith('k', 'v', 'EX', 5)
  })

  it('does not write when ttl is 0', async () => {
    const { redis, cache } = setup()
    await expect(cache.getOrSetRaw('k', async () => 'v', 0)).resolves.toBe('v')
    expect(redis.set).not.toHaveBeenCalled()
  })

  it('still returns the value when the cache write fails', async () => {
    const { redis, cache } = setup()
    redis.set.mockRejectedValueOnce(new Error('redis down'))
    await expect(cache.getOrSetRaw('k', async () => 'v')).resolves.toBe('v')
    await flush()
  })

  it('collapses concurrent misses into one load (single-flight)', async () => {
    const { redis, cache } = setup()
    const gate = deferred<string>()
    const load = jest.fn(() => gate.promise)
    const calls = Array.from({ length: 5 }, () => cache.getOrSetRaw('k', load))
    await flush()
    gate.resolve('shared')
    await expect(Promise.all(calls)).resolves.toEqual(Array(5).fill('shared'))
    expect(load).toHaveBeenCalledTimes(1)
    expect(redis.set).toHaveBeenCalledTimes(1)
  })

  it('shares a load failure with all waiters, then lets the next call retry', async () => {
    const { cache } = setup()
    const gate = deferred<string>()
    const boom = new Error('db down')
    const load = jest.fn(() => gate.promise)
    const calls = [cache.getOrSetRaw('k', load), cache.getOrSetRaw('k', load)]
    await flush()
    gate.reject(boom)
    await expect(calls[0]).rejects.toBe(boom)
    await expect(calls[1]).rejects.toBe(boom)
    expect(load).toHaveBeenCalledTimes(1)

    await expect(cache.getOrSetRaw('k', async () => 'retry')).resolves.toBe('retry')
  })

  it('keeps different keys independent', async () => {
    const { cache } = setup()
    const load = jest.fn(async () => 'v')
    await Promise.all([cache.getOrSetRaw('a', load), cache.getOrSetRaw('b', load)])
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('does not write back a value whose load raced an invalidate (generation guard)', async () => {
    const { redis, cache } = setup()
    const gate = deferred<string>()
    const pending = cache.getOrSetRaw('k', () => gate.promise)
    await flush()

    await cache.invalidate('k')
    gate.resolve('stale')
    await expect(pending).resolves.toBe('stale') // the caller still gets its value
    await flush()
    expect(redis.set).not.toHaveBeenCalled()
    expect(redis.store.has('k')).toBe(false)

    const next = jest.fn(async () => 'fresh')
    await expect(cache.getOrSetRaw('k', next)).resolves.toBe('fresh')
    expect(next).toHaveBeenCalledTimes(1)
    expect(redis.store.get('k')).toBe('fresh')
  })

  it('invalidate drops the in-flight load so a later call starts a fresh one', async () => {
    const { redis, cache } = setup()
    const oldGate = deferred<string>()
    const oldCall = cache.getOrSetRaw('k', () => oldGate.promise)
    await flush()

    await cache.invalidate('k')
    const newGate = deferred<string>()
    const newLoad = jest.fn(() => newGate.promise)
    const newCall = cache.getOrSetRaw('k', newLoad)
    await flush()
    expect(newLoad).toHaveBeenCalledTimes(1) // not joined to the old load

    // The old load finishing must not evict the new in-flight entry.
    oldGate.resolve('old')
    await expect(oldCall).resolves.toBe('old')
    const joiner = jest.fn(async () => 'unused')
    const joined = cache.getOrSetRaw('k', joiner)
    await flush()
    expect(joiner).not.toHaveBeenCalled()

    newGate.resolve('new')
    await expect(newCall).resolves.toBe('new')
    await expect(joined).resolves.toBe('new')
    await flush()
    expect(redis.store.get('k')).toBe('new')
  })

  it('invalidating one key does not block write-back of another', async () => {
    const { redis, cache } = setup()
    const gate = deferred<string>()
    const pending = cache.getOrSetRaw('a', () => gate.promise)
    await flush()
    await cache.invalidate('b')
    gate.resolve('va')
    await pending
    await flush()
    expect(redis.store.get('a')).toBe('va')
  })
})

describe('cache.getOrSet (JSON)', () => {
  it('round-trips values through JSON and stores them serialised', async () => {
    const { redis, cache } = setup()
    const value = { data: [{ name: 'Mary', n: 1, ok: true, none: null }] }
    await expect(cache.getOrSet('k', async () => value)).resolves.toEqual(value)
    await flush()
    expect(redis.store.get('k')).toBe(JSON.stringify(value))
    const load = jest.fn(async () => ({ other: 1 }))
    await expect(cache.getOrSet('k', load)).resolves.toEqual(value)
    expect(load).not.toHaveBeenCalled()
  })

  it('passes an explicit TTL through', async () => {
    const { redis, cache } = setup()
    await cache.getOrSet('k', async () => 1, 7)
    expect(redis.set).toHaveBeenCalledWith('k', '1', 'EX', 7)
  })
})
