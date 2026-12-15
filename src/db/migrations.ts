import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import type { Database } from './client.js'

/**
 * Same journal as drizzle-kit's defaults (drizzle.config.ts sets none), so
 * `npm run db:migrate` (drizzle-kit, dev) and `node dist/db/migrate.js`
 * (runtime, production image) can be used interchangeably on one database.
 */
export const MIGRATIONS_TABLE = '__drizzle_migrations'
export const MIGRATIONS_SCHEMA = 'drizzle'

/**
 * `drizzle/` at the repo/image root, resolved from the calling module's URL:
 * src/db/migrate.ts (tsx) and dist/db/migrate.js (node) are both two levels down,
 * so the result does not depend on the current working directory.
 */
export function resolveMigrationsFolder(moduleUrl: string): string {
  return path.resolve(path.dirname(fileURLToPath(moduleUrl)), '..', '..', 'drizzle')
}

/** Applies pending migrations in order, all pending ones in a single transaction (a failure rolls back the whole batch); no-op when up to date. */
export function runMigrations(db: Database, migrationsFolder: string): Promise<void> {
  return migrate(db, {
    migrationsFolder,
    migrationsTable: MIGRATIONS_TABLE,
    migrationsSchema: MIGRATIONS_SCHEMA,
  })
}

/**
 * One-line, human-readable reason for a failure. pg reports an unreachable
 * `localhost` as an AggregateError with an empty message (one error per
 * address tried), so fall back to the inner errors and error codes. A Drizzle
 * query error is described by its driver cause: its own message embeds the SQL
 * and bound params (the query is logged separately, params never).
 */
export function describeError(err: unknown): string {
  if (!(err instanceof Error)) return String(err)
  if ('query' in err && err.cause instanceof Error) return describeError(err.cause)
  if (err.message) return err.message
  if (err instanceof AggregateError && err.errors.length > 0) {
    return [...new Set(err.errors.map(describeError))].join('; ')
  }
  const code = (err as { code?: unknown }).code
  return typeof code === 'string' ? code : err.name
}
