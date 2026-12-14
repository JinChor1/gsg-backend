import type { Pool } from 'pg'

/** Arbitrary app-wide key for the integration-test advisory lock. */
const INT_TEST_LOCK_KEY = 4_242_001

/** Jest hook timeout for integration setup/teardown (must exceed the lock wait). */
export const INT_LOCK_TIMEOUT_MS = 120_000

/** Postgres-side cap on the lock wait, so it fails cleanly before the Jest hook times out. */
const LOCK_WAIT_TIMEOUT = '110s'

/**
 * Jest runs test files in parallel workers, and every *.int.test.ts truncates
 * the same tables. Each file holds this session-level advisory lock for its
 * whole run so they execute one at a time. Returns an idempotent release
 * function; on failure the connection is discarded, so `pool.end()` never hangs.
 */
export async function acquireIntTestLock(pool: Pool): Promise<() => Promise<void>> {
  const client = await pool.connect()
  // pg-pool drops its own error listener while a client is checked out; without
  // this, a dropped connection would emit an unhandled 'error' and crash the worker.
  client.on('error', () => {})
  try {
    await client.query(`SET lock_timeout = '${LOCK_WAIT_TIMEOUT}'`)
    await client.query('SELECT pg_advisory_lock($1)', [INT_TEST_LOCK_KEY])
  } catch (err) {
    client.release(true)
    throw err
  }

  let released = false
  return async () => {
    if (released) return
    released = true
    try {
      await client.query('SELECT pg_advisory_unlock($1)', [INT_TEST_LOCK_KEY])
      client.release()
    } catch {
      // Closing the session releases the lock anyway.
      client.release(true)
    }
  }
}
