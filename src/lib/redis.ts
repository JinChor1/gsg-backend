import { Redis } from 'ioredis'
import type { Logger } from 'pino'

export function createRedis(url: string, logger: Logger): Redis {
  const redis = new Redis(url, {
    // Fail fast instead of queueing commands forever when Redis is down.
    maxRetriesPerRequest: 2,
    enableOfflineQueue: true,
    lazyConnect: true,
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
