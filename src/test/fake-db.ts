import { DrizzleQueryError, Param, SQL } from 'drizzle-orm'
import type { Database } from '../db/client.js'
import { classes as classesTable, teachers as teachersTable } from '../db/schema.js'
import type { SchoolClass } from '../modules/classes/classes.schema.js'
import type { Teacher } from '../modules/teachers/teachers.schema.js'

type PgErrorFields = { constraint?: string; column?: string }

/**
 * A node-postgres-style driver error wrapped the way Drizzle does it: a
 * DrizzleQueryError (message + params contain the bound values) with the pg
 * error in `.cause`.
 */
export function pgDriverError(
  code: string,
  {
    constraint,
    column,
    params = [],
    query = 'insert into "teachers" ("name", "subject", "email", "contact_number") values ($1, $2, $3, $4)',
  }: PgErrorFields & { params?: unknown[]; query?: string } = {},
) {
  const pgError = Object.assign(new Error(`pg error ${code}`), { code, constraint, column })
  return new DrizzleQueryError(query, params, pgError)
}

/** Unique violation on `constraint`, as thrown by Drizzle over node-postgres. */
export function pgUniqueViolation(constraint: string, params: unknown[] = []) {
  return pgDriverError('23505', { constraint, params })
}

/** SQL text of the classes repository's INSERT (as Drizzle renders it). */
export const CLASSES_INSERT_SQL =
  'insert into "classes" ("id", "level", "name", "form_teacher_id", "created_at") values (default, $1, $2, (select "id" from "teachers" where "teachers"."email" = $3), default)'

/** Not-null violation on `column`, as thrown by Drizzle over node-postgres. */
export function pgNotNullViolation(column: string, params: unknown[] = []) {
  return pgDriverError('23502', { column, params, query: CLASSES_INSERT_SQL })
}

/** Unique violation on a classes index, as thrown by Drizzle for the classes INSERT. */
export function pgClassesUniqueViolation(constraint: string, params: unknown[] = []) {
  return pgDriverError('23505', { constraint, params, query: CLASSES_INSERT_SQL })
}

/**
 * A `db.select(...).from(table).where(cond)` builder: either used as a subquery
 * (never awaited) or finished with `.orderBy(...)` (a filtered list query).
 */
class FakeSubquery {
  constructor(
    readonly table: unknown,
    readonly where: unknown,
    readonly orderBy: (_order?: unknown) => Promise<unknown[]>,
  ) {}
}

/** Values bound as parameters anywhere inside a Drizzle SQL object. */
function boundValues(node: unknown): unknown[] {
  if (node instanceof Param) return [node.value]
  if (node instanceof SQL) return node.queryChunks.flatMap(boundValues)
  return []
}

function findSubquery(node: unknown): FakeSubquery | undefined {
  if (node instanceof FakeSubquery) return node
  if (node instanceof SQL) {
    for (const chunk of node.queryChunks) {
      const found = findSubquery(chunk)
      if (found) return found
    }
  }
  return undefined
}

type ClassRow = { level: string; name: string; formTeacherId: number }
type ClassSeed = { level: string; name: string; teacherEmail: string }

/**
 * In-memory stand-in for the Drizzle builder chains used by the repositories:
 *   teachers.list   select(cols).from(teachers).orderBy(order)
 *   teachers.listAvailable
 *                   select(cols).from(teachers).where(notExists(sub)).orderBy(order),
 *                     where sub = select(...).from(classes).where(eq(formTeacherId, teachers.id))
 *   teachers.create insert(teachers).values(input).returning(cols)
 *   classes.list    select(cols).from(classes).innerJoin(teachers, on).orderBy(order)
 *   classes.create  insert(classes).values({ level, name, formTeacherId: sql`${sub}` })
 *                     .returning(cols), where sub = select(...).from(teachers).where(eq(email, $e))
 * It enforces the same rules as the database: unique teacher email
 * (teachers_email_unique), NOT NULL form_teacher_id (unknown teacher email),
 * classes_form_teacher_unique and classes_level_name_unique — raising the same
 * DrizzleQueryError-wrapped pg errors. Teacher ids are 1-based insertion order.
 * Use `failNextSelect` / `failNextInsert` to script driver errors.
 */
export function createFakeDb(initial: Teacher[] = [], initialClasses: ClassSeed[] = []) {
  const teachers: Teacher[] = initial.map((t) => ({ ...t }))
  const classes: ClassRow[] = []
  let selectError: unknown
  let insertError: unknown
  let returnNothing = false

  const takeSelectError = () => {
    const err = selectError
    selectError = undefined
    if (err !== undefined) throw err
  }

  const teacherIdByEmail = (email: unknown) => {
    const index = teachers.findIndex((t) => t.email === email)
    return index === -1 ? undefined : index + 1
  }

  function listTeachers(): Teacher[] {
    return teachers.map((t) => ({ ...t }))
  }

  /** Teachers who are not the form teacher of any class (id = index + 1). */
  function listAvailableTeachers(): Teacher[] {
    const taken = new Set(classes.map((c) => c.formTeacherId))
    return teachers.flatMap((t, index) => (taken.has(index + 1) ? [] : [{ ...t }]))
  }

  function listClasses(): Array<{ level: string; name: string; formTeacherName: string }> {
    return classes.flatMap((c) => {
      const teacher = teachers[c.formTeacherId - 1]
      return teacher ? [{ level: c.level, name: c.name, formTeacherName: teacher.name }] : []
    })
  }

  const select = jest.fn((_columns: unknown) => ({
    from: (table: unknown) => {
      const run = async () => {
        takeSelectError()
        if (table === teachersTable) return listTeachers()
        if (table === classesTable) return listClasses()
        throw new Error('fake db: unknown table')
      }
      const runFiltered = (cond: unknown) => async () => {
        takeSelectError()
        // The only filtered list: teachers WHERE NOT EXISTS (classes of that teacher).
        if (table === teachersTable && findSubquery(cond)?.table === classesTable) {
          return listAvailableTeachers()
        }
        throw new Error('fake db: unsupported filtered select')
      }
      return {
        where: (cond: unknown) => new FakeSubquery(table, cond, runFiltered(cond)),
        innerJoin: (_joined: unknown, _on: unknown) => ({ orderBy: run }),
        orderBy: run,
      }
    },
  }))

  function insertTeacher(input: Teacher): Teacher {
    if (teacherIdByEmail(input.email) !== undefined) {
      throw pgUniqueViolation('teachers_email_unique', Object.values(input))
    }
    const row = {
      name: input.name,
      subject: input.subject,
      email: input.email,
      contactNumber: input.contactNumber,
    }
    teachers.push(row)
    return { ...row }
  }

  function insertClass(level: string, name: string, teacherEmail: unknown) {
    const params = [level, name, teacherEmail]
    const formTeacherId = teacherIdByEmail(teacherEmail)
    if (formTeacherId === undefined) throw pgNotNullViolation('form_teacher_id', params)
    // Index check order follows index creation order in the migration.
    if (classes.some((c) => c.formTeacherId === formTeacherId)) {
      throw pgClassesUniqueViolation('classes_form_teacher_unique', params)
    }
    if (classes.some((c) => c.level === level && c.name === name)) {
      throw pgClassesUniqueViolation('classes_level_name_unique', params)
    }
    classes.push({ level, name, formTeacherId })
    return { level, name, formTeacherName: teachers[formTeacherId - 1]?.name ?? '' }
  }

  const insert = jest.fn((table: unknown) => ({
    values: (input: Record<string, unknown>) => ({
      returning: async (_columns: unknown) => {
        if (insertError !== undefined) {
          const err = insertError
          insertError = undefined
          throw err
        }
        let row: unknown
        if (table === teachersTable) {
          row = insertTeacher(input as Teacher)
        } else if (table === classesTable) {
          const sub = findSubquery(input.formTeacherId)
          if (!sub || sub.table !== teachersTable) {
            throw new Error('fake db: formTeacherId must be a teachers subquery')
          }
          row = insertClass(String(input.level), String(input.name), boundValues(sub.where)[0])
        } else {
          throw new Error('fake db: unknown table')
        }
        if (returnNothing) {
          returnNothing = false
          return []
        }
        return [row]
      },
    }),
  }))

  for (const c of initialClasses) insertClass(c.level, c.name, c.teacherEmail)

  return {
    db: { select, insert } as unknown as Database,
    /** Public teacher rows in insertion order (id = index + 1). Mutable. */
    teachers,
    /** Class rows in insertion order. */
    classes,
    select,
    insert,
    /** Classes in API shape, as the list query would return them. */
    publicClasses(): SchoolClass[] {
      return listClasses().map(({ level, name, formTeacherName }) => ({
        level,
        name,
        formTeacher: { name: formTeacherName },
      }))
    },
    failNextSelect(err: unknown) {
      selectError = err
    },
    failNextInsert(err: unknown) {
      insertError = err
    },
    /** Make the next INSERT ... RETURNING resolve to no rows (the row is still stored). */
    returnNothingNext() {
      returnNothing = true
    },
  }
}

export type FakeDb = ReturnType<typeof createFakeDb>
