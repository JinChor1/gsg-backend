import { eq, sql } from 'drizzle-orm'
import type { Redis } from 'ioredis'
import type { Logger } from 'pino'
import { z } from 'zod'
import { createClassBody, type CreateClassInput } from '../modules/classes/classes.schema.js'
import { CLASSES_LIST_CACHE_KEY } from '../modules/classes/classes.service.js'
import {
  TEACHERS_AVAILABLE_CACHE_KEY,
  TEACHERS_LIST_CACHE_KEY,
} from '../modules/teachers/teachers.service.js'
import { createTeacherBody, type CreateTeacherInput } from '../modules/teachers/teachers.schema.js'
import type { Database } from './client.js'
import { classes, teachers } from './schema.js'
import { SEED_CLASSES, SEED_TEACHERS } from './seed-data.js'

export type SeedOptions = { reset: boolean }
type Counts = { inserted: number; skipped: number }
export type SeedResult = { teachers: Counts; classes: Counts }
export type SeedData = { teachers: CreateTeacherInput[]; classes: CreateClassInput[] }

/** List cache keys the seed makes stale (the GET endpoints' read-through cache). */
export const SEED_CACHE_KEYS = [
  TEACHERS_LIST_CACHE_KEY,
  TEACHERS_AVAILABLE_CACHE_KEY,
  CLASSES_LIST_CACHE_KEY,
] as const

/**
 * Parses raw seed rows with the API's own request schemas (same trimming and
 * lower-casing as POST) and checks every class references a seeded teacher, so
 * the class insert's teacher subquery can never resolve to NULL.
 * Throws a descriptive error on invalid data.
 */
export function parseSeedData(
  rawTeachers: readonly unknown[] = SEED_TEACHERS,
  rawClasses: readonly unknown[] = SEED_CLASSES,
): SeedData {
  const parseAll = <S extends z.ZodType>(schema: S, rows: readonly unknown[], label: string) =>
    rows.map((row, i) => {
      const parsed = schema.safeParse(row)
      if (!parsed.success) {
        throw new Error(`Invalid seed ${label} #${i + 1}:\n${z.prettifyError(parsed.error)}`)
      }
      return parsed.data as z.output<S>
    })

  const parsedTeachers = parseAll(createTeacherBody, rawTeachers, 'teacher')
  const parsedClasses = parseAll(createClassBody, rawClasses, 'class')
  const emails = new Set(parsedTeachers.map((t) => t.email))
  for (const c of parsedClasses) {
    if (!emails.has(c.teacherEmail)) {
      throw new Error(`Invalid seed class ${c.name}: no seed teacher with email ${c.teacherEmail}`)
    }
  }
  return { teachers: parsedTeachers, classes: parsedClasses }
}

/** CLI arguments: only `--reset` is accepted. Throws on anything else. */
export function parseSeedArgs(argv: readonly string[]): SeedOptions {
  const unknown = argv.filter((arg) => arg !== '--reset')
  if (unknown.length > 0) {
    throw new Error(`Unknown argument(s): ${unknown.join(' ')}. Usage: seed [--reset]`)
  }
  return { reset: argv.includes('--reset') }
}

/**
 * Seeds the sample teachers and classes in one transaction (two INSERTs, plus a
 * TRUNCATE with `reset`). Without `reset` it only adds what is missing:
 * `ON CONFLICT DO NOTHING` skips a teacher whose email exists and a class whose
 * level + name or form teacher slot is taken (either unique index), so re-runs
 * are safe and existing data is kept. Does not touch the cache: call
 * `clearListCaches` after it succeeds.
 */
export async function seed(
  db: Database,
  { reset }: SeedOptions,
  data: SeedData = parseSeedData(),
): Promise<SeedResult> {
  return db.transaction(async (tx) => {
    if (reset) {
      await tx.execute(sql`TRUNCATE TABLE classes, teachers RESTART IDENTITY CASCADE`)
    }

    const insertedTeachers = data.teachers.length
      ? await tx
          .insert(teachers)
          .values(data.teachers)
          .onConflictDoNothing()
          .returning({ id: teachers.id })
      : []

    // Each row resolves its teacher by email in a subquery (as the classes repository does).
    const insertedClasses = data.classes.length
      ? await tx
          .insert(classes)
          .values(
            data.classes.map(({ level, name, teacherEmail }) => ({
              level,
              name,
              formTeacherId: sql`${tx
                .select({ id: teachers.id })
                .from(teachers)
                .where(eq(teachers.email, teacherEmail))}`,
            })),
          )
          .onConflictDoNothing()
          .returning({ id: classes.id })
      : []

    return {
      teachers: counts(data.teachers.length, insertedTeachers.length),
      classes: counts(data.classes.length, insertedClasses.length),
    }
  })
}

const counts = (total: number, inserted: number): Counts => ({
  inserted,
  skipped: total - inserted,
})

/**
 * Deletes the cached GET lists so they are rebuilt from the seeded tables.
 * Fail-open like src/lib/cache.ts: a Redis error is logged and reported as
 * `false`, never thrown (the TTL bounds staleness anyway).
 */
export async function clearListCaches(
  redis: Pick<Redis, 'del'>,
  logger: Pick<Logger, 'warn'>,
): Promise<boolean> {
  try {
    await redis.del(...SEED_CACHE_KEYS)
    return true
  } catch (err) {
    logger.warn({ err, keys: SEED_CACHE_KEYS }, 'seed: clearing cached lists failed')
    return false
  }
}

/** One-line summary for the CLI log. */
export function formatSeedSummary(result: SeedResult, { reset }: SeedOptions): string {
  const part = (label: string, c: Counts) => `${label} ${c.inserted} inserted, ${c.skipped} skipped`
  return `seed${reset ? ' (reset)' : ''}: ${part('teachers', result.teachers)}; ${part('classes', result.classes)}`
}
