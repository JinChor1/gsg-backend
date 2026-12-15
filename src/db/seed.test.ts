import { drizzle } from 'drizzle-orm/node-postgres'
import { createFakeRedis } from '../test/test-app.js'
import * as schema from './schema.js'
import {
  clearListCaches,
  formatSeedSummary,
  parseSeedArgs,
  parseSeedData,
  seed,
  SEED_CACHE_KEYS,
} from './seed.js'
import { SEED_CLASSES, SEED_TEACHERS } from './seed-data.js'

const mary = {
  name: 'Mary',
  subject: 'Mathematics',
  email: 'teachermary@gmail.com',
  contactNumber: '68129414',
}
const ken = {
  name: 'Ken',
  subject: 'Mother Tongue Language',
  email: 'teacherken@gmail.com',
  contactNumber: '61824191',
}

describe('parseSeedData', () => {
  it('accepts the assignment sample data unchanged (it already passes the API schemas)', () => {
    expect(parseSeedData()).toEqual({
      teachers: [mary, ken],
      classes: [
        { level: 'Primary 1', name: 'Class 1A', teacherEmail: mary.email },
        { level: 'Primary 2', name: 'Class 2B', teacherEmail: ken.email },
      ],
    })
    expect(parseSeedData(SEED_TEACHERS, SEED_CLASSES)).toEqual(parseSeedData())
  })

  it('normalises like the API (trim, lower-case email)', () => {
    const data = parseSeedData(
      [{ ...mary, name: '  Mary ', email: ' TeacherMary@Gmail.com ' }],
      [{ level: 'Primary 1', name: 'Class 1A', teacherEmail: 'TEACHERMARY@gmail.com' }],
    )
    expect(data.teachers[0]).toEqual(mary)
    expect(data.classes[0]?.teacherEmail).toBe(mary.email)
  })

  it('rejects a teacher the API would reject', () => {
    expect(() => parseSeedData([{ ...mary, contactNumber: '123' }], [])).toThrow(
      /Invalid seed teacher #1[\s\S]*contactNumber/,
    )
  })

  it('rejects a class the API would reject', () => {
    expect(() =>
      parseSeedData([mary], [{ level: 'Primary 9', name: 'X', teacherEmail: mary.email }]),
    ).toThrow(/Invalid seed class #1[\s\S]*level/)
  })

  it('rejects a class whose teacher is not in the seed', () => {
    expect(() =>
      parseSeedData([mary], [{ level: 'Primary 1', name: 'Class 1A', teacherEmail: ken.email }]),
    ).toThrow('Invalid seed class Class 1A: no seed teacher with email teacherken@gmail.com')
  })
})

describe('parseSeedArgs', () => {
  it('defaults to reset: false', () => {
    expect(parseSeedArgs([])).toEqual({ reset: false })
  })

  it('accepts --reset', () => {
    expect(parseSeedArgs(['--reset'])).toEqual({ reset: true })
  })

  it('rejects unknown arguments', () => {
    expect(() => parseSeedArgs(['--rest', 'x'])).toThrow(
      'Unknown argument(s): --rest x. Usage: seed [--reset]',
    )
  })
})

describe('clearListCaches', () => {
  const logger = () => ({ warn: jest.fn() })

  it('deletes every list cache key', async () => {
    const redis = createFakeRedis()
    redis.store.set('teachers:list', '{"data":[]}')
    redis.store.set('teachers:available', '{"data":[]}')
    redis.store.set('classes:list', '{"data":[]}')
    redis.store.set('other', 'kept')
    const log = logger()
    await expect(clearListCaches(redis as never, log)).resolves.toBe(true)
    expect(SEED_CACHE_KEYS).toEqual(['teachers:list', 'teachers:available', 'classes:list'])
    expect(redis.del).toHaveBeenCalledWith('teachers:list', 'teachers:available', 'classes:list')
    expect([...redis.store.keys()]).toEqual(['other'])
    expect(log.warn).not.toHaveBeenCalled()
  })

  it('fails open: logs a warning and resolves false when Redis errors', async () => {
    const err = new Error('Connection is closed.')
    const redis = { del: jest.fn(async () => Promise.reject(err)) }
    const log = logger()
    await expect(clearListCaches(redis as never, log)).resolves.toBe(false)
    expect(log.warn).toHaveBeenCalledWith(
      { err, keys: SEED_CACHE_KEYS },
      'seed: clearing cached lists failed',
    )
  })
})

describe('formatSeedSummary', () => {
  const result = { teachers: { inserted: 2, skipped: 0 }, classes: { inserted: 1, skipped: 1 } }

  it('summarises counts on one line', () => {
    expect(formatSeedSummary(result, { reset: false })).toBe(
      'seed: teachers 2 inserted, 0 skipped; classes 1 inserted, 1 skipped',
    )
    expect(formatSeedSummary(result, { reset: true })).toMatch(/^seed \(reset\): /)
  })
})

/**
 * Real Drizzle over a capturing node-postgres client: pins the exact SQL the
 * seed sends inside its transaction, without a database.
 */
function setup(returned: { teachers: number; classes: number }) {
  const queries: Array<{ text: string; values: unknown[] }> = []
  const client = {
    query: jest.fn(async (q: string | { text: string }, values: unknown[] = []) => {
      const text = typeof q === 'string' ? q : q.text
      queries.push({ text, values })
      const n = text.startsWith('insert into "teachers"')
        ? returned.teachers
        : text.startsWith('insert into "classes"')
          ? returned.classes
          : 0
      return { rows: Array.from({ length: n }, (_, i) => [i + 1]), fields: [] }
    }),
  }
  const db = drizzle(client as never, { schema, casing: 'snake_case' })
  return { db, queries }
}

const TEACHERS_INSERT =
  'insert into "teachers" ("id", "name", "subject", "email", "contact_number", "created_at") ' +
  'values (default, $1, $2, $3, $4, default), (default, $5, $6, $7, $8, default) ' +
  'on conflict do nothing returning "id"'
const CLASSES_INSERT =
  'insert into "classes" ("id", "level", "name", "form_teacher_id", "created_at") ' +
  'values (default, $1, $2, (select "id" from "teachers" where "teachers"."email" = $3), default), ' +
  '(default, $4, $5, (select "id" from "teachers" where "teachers"."email" = $6), default) ' +
  'on conflict do nothing returning "id"'

describe('seed', () => {
  it('inserts in one transaction: one multi-row INSERT per table, ON CONFLICT DO NOTHING', async () => {
    const { db, queries } = setup({ teachers: 2, classes: 2 })
    await expect(seed(db, { reset: false })).resolves.toEqual({
      teachers: { inserted: 2, skipped: 0 },
      classes: { inserted: 2, skipped: 0 },
    })
    expect(queries.map((q) => q.text)).toEqual(['begin', TEACHERS_INSERT, CLASSES_INSERT, 'commit'])
    expect(queries[1]?.values).toEqual([...Object.values(mary), ...Object.values(ken)])
    expect(queries[2]?.values).toEqual([
      'Primary 1',
      'Class 1A',
      mary.email,
      'Primary 2',
      'Class 2B',
      ken.email,
    ])
  })

  it('reports conflicting rows as skipped', async () => {
    const { db } = setup({ teachers: 0, classes: 1 })
    await expect(seed(db, { reset: false })).resolves.toEqual({
      teachers: { inserted: 0, skipped: 2 },
      classes: { inserted: 1, skipped: 1 },
    })
  })

  it('with reset, truncates both tables first inside the same transaction', async () => {
    const { db, queries } = setup({ teachers: 2, classes: 2 })
    await seed(db, { reset: true })
    expect(queries.map((q) => q.text)).toEqual([
      'begin',
      'TRUNCATE TABLE classes, teachers RESTART IDENTITY CASCADE',
      TEACHERS_INSERT,
      CLASSES_INSERT,
      'commit',
    ])
  })

  it('rolls back and rethrows when a statement fails', async () => {
    const { db, queries } = setup({ teachers: 2, classes: 2 })
    const client = (db as unknown as { $client: { query: jest.Mock } }).$client
    const original = client.query.getMockImplementation()
    client.query.mockImplementation(async (q: string | { text: string }, values?: unknown[]) => {
      const text = typeof q === 'string' ? q : q.text
      if (text.startsWith('insert into "classes"')) throw new Error('boom')
      return original?.(q, values)
    })
    await expect(seed(db, { reset: false })).rejects.toThrow()
    expect(queries.map((q) => q.text).at(-1)).toBe('rollback')
  })

  it('skips the INSERTs for empty data', async () => {
    const { db, queries } = setup({ teachers: 0, classes: 0 })
    await expect(seed(db, { reset: false }, { teachers: [], classes: [] })).resolves.toEqual({
      teachers: { inserted: 0, skipped: 0 },
      classes: { inserted: 0, skipped: 0 },
    })
    expect(queries.map((q) => q.text)).toEqual(['begin', 'commit'])
  })
})
