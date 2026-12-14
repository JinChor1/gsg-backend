import { DrizzleQueryError } from 'drizzle-orm'
import type { Database } from '../db/client.js'
import type { Teacher } from '../modules/teachers/teachers.schema.js'

/**
 * A node-postgres-style driver error wrapped the way Drizzle does it: a
 * DrizzleQueryError (message + params contain the bound values) with the pg
 * error in `.cause`.
 */
export function pgDriverError(
  code: string,
  { constraint, params = [] }: { constraint?: string; params?: unknown[] } = {},
) {
  const pgError = Object.assign(new Error(`pg error ${code}`), { code, constraint })
  return new DrizzleQueryError(
    'insert into "teachers" ("name", "subject", "email", "contact_number") values ($1, $2, $3, $4)',
    params,
    pgError,
  )
}

/** Unique violation on `constraint`, as thrown by Drizzle over node-postgres. */
export function pgUniqueViolation(constraint: string, params: unknown[] = []) {
  return pgDriverError('23505', { constraint, params })
}

/**
 * In-memory stand-in for the Drizzle builder chains used by the teachers
 * repository:
 *   db.select(cols).from(table).orderBy(order)          → rows
 *   db.insert(table).values(input).returning(cols)      → [row]
 * Emails are unique (like the `teachers_email_unique` index). Use
 * `failNextSelect` / `failNextInsert` to simulate driver errors.
 */
export function createFakeDb(initial: Teacher[] = []) {
  const teachers: Teacher[] = initial.map((t) => ({ ...t }))
  let selectError: unknown
  let insertError: unknown

  const orderBy = jest.fn(async (_order: unknown): Promise<Teacher[]> => {
    if (selectError !== undefined) {
      const err = selectError
      selectError = undefined
      throw err
    }
    return teachers.map((t) => ({ ...t }))
  })
  const from = jest.fn((_table: unknown) => ({ orderBy }))
  const select = jest.fn((_columns: unknown) => ({ from }))

  let insertedRows: Teacher[] | undefined
  const returning = jest.fn(async (_columns: unknown): Promise<Teacher[]> => {
    if (insertError !== undefined) {
      const err = insertError
      insertError = undefined
      throw err
    }
    return insertedRows ?? []
  })
  const values = jest.fn((input: Teacher) => {
    insertedRows = undefined
    if (insertError === undefined) {
      if (teachers.some((t) => t.email === input.email)) {
        insertError = pgUniqueViolation('teachers_email_unique', Object.values(input))
      } else {
        const row = {
          name: input.name,
          subject: input.subject,
          email: input.email,
          contactNumber: input.contactNumber,
        }
        teachers.push(row)
        insertedRows = [{ ...row }]
      }
    }
    return { returning }
  })
  const insert = jest.fn((_table: unknown) => ({ values }))

  return {
    db: { select, insert } as unknown as Database,
    teachers,
    select,
    from,
    orderBy,
    insert,
    values,
    returning,
    failNextSelect(err: unknown) {
      selectError = err
    },
    failNextInsert(err: unknown) {
      insertError = err
    },
    /** Make the next INSERT ... RETURNING resolve to no rows. */
    returnNothingNext() {
      returning.mockResolvedValueOnce([])
    },
  }
}

export type FakeDb = ReturnType<typeof createFakeDb>
