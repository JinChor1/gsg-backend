import type { Cache } from '../../lib/cache.js'
import { HttpError } from '../../lib/http-error.js'
import { isUniqueViolation } from '../../lib/pg-errors.js'
import type { TeachersRepository } from './teachers.repository.js'
import type { CreateTeacherInput, ListTeachersQuery, Teacher } from './teachers.schema.js'

/** Redis key of the cached GET /api/teachers payload. */
export const TEACHERS_LIST_CACHE_KEY = 'teachers:list'

/**
 * Redis key of the cached GET /api/teachers?available=true payload. Changes when
 * a teacher is created *or* a class is created (its form teacher stops being
 * available), so the classes service invalidates it too.
 */
export const TEACHERS_AVAILABLE_CACHE_KEY = 'teachers:available'

export const TEACHERS_EMAIL_UNIQUE = 'teachers_email_unique'

export type TeachersServiceDeps = {
  repo: TeachersRepository
  cache: Pick<Cache, 'getOrSetRaw' | 'invalidate'>
}

export function createTeachersService({ repo, cache }: TeachersServiceDeps) {
  return {
    /**
     * The serialised GET /api/teachers body (`{"data":[...]}`): all teachers, or
     * only those without a class when `available` is true. Each variant is
     * cached under its own key as the final JSON string, so a cache hit is sent
     * without parse/stringify.
     */
    listJson({ available }: ListTeachersQuery = { available: false }): Promise<string> {
      if (available) {
        return cache.getOrSetRaw(TEACHERS_AVAILABLE_CACHE_KEY, async () =>
          JSON.stringify({ data: await repo.listAvailable() }),
        )
      }
      return cache.getOrSetRaw(TEACHERS_LIST_CACHE_KEY, async () =>
        JSON.stringify({ data: await repo.list() }),
      )
    },

    async create(input: CreateTeacherInput): Promise<Teacher> {
      let teacher: Teacher
      try {
        // Uniqueness is enforced by the DB index (race-safe), not a pre-check.
        teacher = await repo.create(input)
      } catch (err) {
        if (isUniqueViolation(err, TEACHERS_EMAIL_UNIQUE)) {
          throw HttpError.conflict(`A teacher with email ${input.email} already exists`)
        }
        throw err
      }
      // A new teacher has no class yet: it joins both teacher lists, while
      // 'classes:list' (which embeds teacher names) is unaffected. A future
      // teacher update/delete must invalidate all three.
      await cache.invalidate(TEACHERS_LIST_CACHE_KEY, TEACHERS_AVAILABLE_CACHE_KEY)
      return teacher
    },
  }
}

export type TeachersService = ReturnType<typeof createTeachersService>
