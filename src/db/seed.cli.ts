/**
 * Seed CLI (composition only; logic lives in seed.ts):
 *   tsx --env-file-if-exists=.env src/db/seed.cli.ts [--reset]
 * Needs DATABASE_URL and REDIS_URL (src/config/env.ts). Exits non-zero on failure.
 */
import { loadEnv } from '../config/env.js'
import { createLogger } from '../lib/logger.js'
import { createRedis } from '../lib/redis.js'
import { toLoggableError } from '../middleware/error-handler.js'
import { createDb } from './client.js'
import { clearListCaches, formatSeedSummary, parseSeedArgs, parseSeedData, seed } from './seed.js'

let env: ReturnType<typeof loadEnv>
try {
  env = loadEnv()
} catch (err) {
  // No logger yet (it needs the env): plain message, no stack trace.
  console.error(err instanceof Error ? err.message : String(err))
  console.error('Set DATABASE_URL and REDIS_URL (copy .env.example to .env).')
  process.exit(1)
}
const logger = createLogger(env.LOG_LEVEL, env.NODE_ENV === 'development')
let options: ReturnType<typeof parseSeedArgs>
let data: ReturnType<typeof parseSeedData>
try {
  options = parseSeedArgs(process.argv.slice(2))
  data = parseSeedData()
} catch (err) {
  // Bad arguments or invalid sample data: a readable message, no stack trace.
  logger.error(err instanceof Error ? err.message : String(err))
  process.exit(1)
}
const { db, pool } = createDb(env.DATABASE_URL, 1)
const redis = createRedis(env.REDIS_URL, logger)

try {
  const result = await seed(db, options, data)
  await redis.connect().catch((err: unknown) => {
    logger.warn({ err }, 'redis unavailable: cached lists not cleared (they expire by TTL)')
  })
  if (redis.status === 'ready') await clearListCaches(redis, logger)
  logger.info(formatSeedSummary(result, options))
} catch (err) {
  // Drop Drizzle's bound params (emails, phone numbers) from the log.
  logger.error({ err: toLoggableError(err) }, 'seed failed')
  process.exitCode = 1
} finally {
  if (redis.status === 'ready') await redis.quit().catch(() => redis.disconnect())
  else redis.disconnect()
  await pool.end()
}
