/**
 * Runtime migration CLI (composition only; logic lives in migrations.ts).
 * Uses drizzle-orm's migrator, not drizzle-kit (a devDependency absent from the
 * production image):
 *   node --env-file-if-exists=.env dist/db/migrate.js
 * Needs only DATABASE_URL (no Redis). Exits non-zero on failure.
 */
import { loadDbEnv } from '../config/env.js'
import { createLogger } from '../lib/logger.js'
import { toLoggableError } from '../middleware/error-handler.js'
import { createDb } from './client.js'
import { describeError, resolveMigrationsFolder, runMigrations } from './migrations.js'

let env: ReturnType<typeof loadDbEnv>
try {
  env = loadDbEnv()
} catch (err) {
  // No logger yet (it needs the env): plain message, no stack trace.
  console.error(err instanceof Error ? err.message : String(err))
  console.error('Set DATABASE_URL (copy .env.example to .env).')
  process.exit(1)
}
const logger = createLogger(env.LOG_LEVEL, env.NODE_ENV === 'development')
const migrationsFolder = resolveMigrationsFolder(import.meta.url)
const { db, pool } = createDb(env.DATABASE_URL, 1)

try {
  logger.info({ migrationsFolder }, 'applying migrations')
  await runMigrations(db, migrationsFolder)
  logger.info('migrations up to date')
} catch (err) {
  // Readable reason in the message; Drizzle's bound params are dropped from the log.
  logger.error({ err: toLoggableError(err) }, `migration failed: ${describeError(err)}`)
  process.exitCode = 1
} finally {
  await pool.end()
}
