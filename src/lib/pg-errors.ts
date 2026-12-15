/** SQLSTATE for unique_violation. */
export const PG_UNIQUE_VIOLATION = '23505'

/** SQLSTATE for not_null_violation. */
export const PG_NOT_NULL_VIOLATION = '23502'

type PgErrorLike = { code?: unknown; constraint?: unknown; column?: unknown; cause?: unknown }

function asPgError(err: unknown): PgErrorLike | undefined {
  return typeof err === 'object' && err !== null ? (err as PgErrorLike) : undefined
}

/**
 * True when `err`, or the error in its `.cause`, satisfies `test`. Drizzle may
 * wrap driver errors (e.g. DrizzleQueryError) with the pg error in `.cause`, so
 * both levels are checked.
 */
function someLevel(err: unknown, test: (candidate: PgErrorLike) => boolean): boolean {
  const outer = asPgError(err)
  return [outer, asPgError(outer?.cause)].some(
    (candidate) => candidate !== undefined && test(candidate),
  )
}

/**
 * True when `err` is a Postgres unique violation, optionally on a specific
 * constraint/index.
 */
export function isUniqueViolation(err: unknown, constraint?: string): boolean {
  return someLevel(
    err,
    (e) =>
      e.code === PG_UNIQUE_VIOLATION && (constraint === undefined || e.constraint === constraint),
  )
}

/** True when `err` is a Postgres NOT NULL violation, optionally on a specific column. */
export function isNotNullViolation(err: unknown, column?: string): boolean {
  return someLevel(
    err,
    (e) => e.code === PG_NOT_NULL_VIOLATION && (column === undefined || e.column === column),
  )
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
