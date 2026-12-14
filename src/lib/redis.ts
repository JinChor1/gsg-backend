import { Redis } from 'ioredis'
import type { Logger } from 'pino'

export function createRedis(url: string, logger: Logger): Redis {
  const redis = new Redis(url, {
    // Redis is a performance layer: when it is down, fail each command fast
    // (callers fall back to the DB / pass the rate limiter) instead of waiting
    // through reconnect back-off.
    commandTimeout: 250,
    maxRetriesPerRequest: 1,
    enableOfflineQueue: true,
    lazyConnect: true,
    // Batch commands issued in the same tick (rate-limit + cache) into one write.
    enableAutoPipelining: true,
  })
  // Without a listener ioredis prints "Unhandled error event" on every retry.
  let lastLogged = 0
  redis.on('error', (err) => {
    if (Date.now() - lastLogged > 30_000) {
      lastLogged = Date.now()
      logger.warn(
        { code: (err as NodeJS.ErrnoException).code, msg: err.message },
        'redis connection error',
      )
    }
  })
  return redis
}

export type { Redis }
