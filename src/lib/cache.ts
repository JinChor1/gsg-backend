import type { Redis } from 'ioredis'
import type { Logger } from 'pino'

/**
 * Read-through cache on Redis. Cache failures are logged and bypassed so a
 * Redis outage degrades performance, never correctness or availability.
 *
 * Per process it also:
 * - collapses concurrent misses for a key into one load (single-flight), so an
 *   invalidation doesn't send every waiting request to the database;
 * - skips writing a loaded value back if the key was invalidated while it was
 *   loading (generation check), so a read that raced a write can't re-cache the
 *   old value. Across several API instances the TTL still bounds staleness.
 */
export function createCache(redis: Redis, logger: Logger, defaultTtlSeconds: number) {
  const generations = new Map<string, number>()
  const inflight = new Map<string, Promise<string>>()
  const generationOf = (key: string) => generations.get(key) ?? 0

  async function read(key: string): Promise<string | null> {
    try {
      return await redis.get(key)
    } catch (err) {
      logger.warn({ err, key }, 'cache read failed')
      return null
    }
  }

  /**
   * Cache a pre-serialised string (e.g. a whole JSON response body) so a hit is
   * returned as-is: no JSON.parse + re-stringify per request.
   */
  async function getOrSetRaw(
    key: string,
    load: () => Promise<string>,
    ttl = defaultTtlSeconds,
  ): Promise<string> {
    const hit = await read(key)
    if (hit !== null) return hit

    const pending = inflight.get(key)
    if (pending) return pending

    const startGeneration = generationOf(key)
    const loading = load()
      .then((value) => {
        if (ttl > 0 && generationOf(key) === startGeneration) {
          redis.set(key, value, 'EX', ttl).catch((err: unknown) => {
            logger.warn({ err, key }, 'cache write failed')
          })
        }
        return value
      })
      .finally(() => {
        if (inflight.get(key) === loading) inflight.delete(key)
      })
    inflight.set(key, loading)
    return loading
  }

  return {
    getOrSetRaw,

    async getOrSet<T>(key: string, load: () => Promise<T>, ttl = defaultTtlSeconds): Promise<T> {
      const raw = await getOrSetRaw(key, async () => JSON.stringify(await load()), ttl)
      return JSON.parse(raw) as T
    },

    async invalidate(...keys: string[]): Promise<void> {
      if (keys.length === 0) return
      for (const key of keys) {
        generations.set(key, generationOf(key) + 1)
        inflight.delete(key)
      }
      try {
        await redis.del(...keys)
      } catch (err) {
        logger.warn({ err, keys }, 'cache invalidate failed')
      }
    },
  }
}

export type Cache = ReturnType<typeof createCache>
