/** SQLSTATE for unique_violation. */
export const PG_UNIQUE_VIOLATION = '23505'

type PgErrorLike = { code?: unknown; constraint?: unknown; cause?: unknown }

function asPgError(err: unknown): PgErrorLike | undefined {
  return typeof err === 'object' && err !== null ? (err as PgErrorLike) : undefined
}

/**
 * True when `err` is a Postgres unique violation, optionally on a specific
 * constraint/index. Drizzle may wrap driver errors (e.g. DrizzleQueryError)
 * with the pg error in `.cause`, so both levels are checked.
 */
export function isUniqueViolation(err: unknown, constraint?: string): boolean {
  const outer = asPgError(err)
  for (const candidate of [outer, asPgError(outer?.cause)]) {
    if (
      candidate?.code === PG_UNIQUE_VIOLATION &&
      (constraint === undefined || candidate.constraint === constraint)
    ) {
      return true
    }
  }
  return false
}

/** The SQLSTATE of a pg error, unwrapping Drizzle's `.cause` if needed. */
export function pgErrorCode(err: unknown): string | undefined {
  const outer = asPgError(err)
  for (const candidate of [outer, asPgError(outer?.cause)]) {
    if (typeof candidate?.code === 'string' && /^[0-9A-Z]{5}$/.test(candidate.code)) {
      return candidate.code
    }
  }
  return undefined
}
