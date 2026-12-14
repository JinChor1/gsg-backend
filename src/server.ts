import { createApp } from './app.js'
import { loadEnv } from './config/env.js'
import { createDb } from './db/client.js'
import { createCache } from './lib/cache.js'
import { createLogger } from './lib/logger.js'
import { createRedis } from './lib/redis.js'

const env = loadEnv()
const logger = createLogger(env.LOG_LEVEL, env.NODE_ENV === 'development')
const { db, pool } = createDb(env.DATABASE_URL, env.DB_POOL_MAX)
const redis = createRedis(env.REDIS_URL, logger)
const cache = createCache(redis, logger, env.CACHE_TTL_SECONDS)

await redis.connect().catch((err: unknown) => {
  // Redis is a performance layer: start anyway, ioredis keeps reconnecting.
  logger.warn({ err }, 'redis unavailable at startup')
})

const app = createApp({ env, logger, db, redis, cache })
const server = app.listen(env.PORT, () => {
  logger.info(`API listening on http://localhost:${env.PORT}`)
})
// Slightly above typical load-balancer idle timeout to avoid 502s on reused sockets.
server.keepAliveTimeout = 65_000

let shuttingDown = false
async function shutdown(signal: string) {
  if (shuttingDown) return
  shuttingDown = true
  logger.info({ signal }, 'shutting down')
  const force = setTimeout(() => process.exit(1), 10_000).unref()
  server.close(async () => {
    await Promise.allSettled([pool.end(), redis.quit()])
    clearTimeout(force)
    process.exit(0)
  })
}
process.on('SIGTERM', () => void shutdown('SIGTERM'))
process.on('SIGINT', () => void shutdown('SIGINT'))
