import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { createDb } from './client.js'

/**
 * Applies pending SQL migrations from ./drizzle. Used in production (the image
 * has no drizzle-kit): `node dist/db/migrate.js`. Forward-only and idempotent.
 */
const url = process.env.DATABASE_URL
if (!url) throw new Error('DATABASE_URL is required')

const { db, pool } = createDb(url, 1)
try {
  await migrate(db, { migrationsFolder: 'drizzle' })
  console.log('migrations applied')
} finally {
  await pool.end()
}
