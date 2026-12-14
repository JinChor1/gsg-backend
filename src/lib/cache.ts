import type { Redis } from 'ioredis'
import type { Logger } from 'pino'

/**
 * Read-through cache on Redis. Cache failures are logged and bypassed so a
 * Redis outage degrades performance, never correctness or availability.
 */
export function createCache(redis: Redis, logger: Logger, defaultTtlSeconds: number) {
  return {
    async getOrSet<T>(key: string, load: () => Promise<T>, ttl = defaultTtlSeconds): Promise<T> {
      try {
        const hit = await redis.get(key)
        if (hit !== null) return JSON.parse(hit) as T
      } catch (err) {
        logger.warn({ err, key }, 'cache read failed')
      }
      const value = await load()
      if (ttl > 0) {
        redis.set(key, JSON.stringify(value), 'EX', ttl).catch((err: unknown) => {
          logger.warn({ err, key }, 'cache write failed')
        })
      }
      return value
    },

    async invalidate(...keys: string[]): Promise<void> {
      if (keys.length === 0) return
      try {
        await redis.del(...keys)
      } catch (err) {
        logger.warn({ err, keys }, 'cache invalidate failed')
      }
    },
  }
}

export type Cache = ReturnType<typeof createCache>
