import type { Cache } from '../../lib/cache.js'
import { HttpError } from '../../lib/http-error.js'
import { isUniqueViolation } from '../../lib/pg-errors.js'
import type { TeachersRepository } from './teachers.repository.js'
import type { CreateTeacherInput, Teacher } from './teachers.schema.js'

/** Redis key of the cached GET /api/teachers payload. */
export const TEACHERS_LIST_CACHE_KEY = 'teachers:list'

export const TEACHERS_EMAIL_UNIQUE = 'teachers_email_unique'

export type TeachersServiceDeps = {
  repo: TeachersRepository
  cache: Pick<Cache, 'getOrSetRaw' | 'invalidate'>
}

export function createTeachersService({ repo, cache }: TeachersServiceDeps) {
  return {
    /**
     * The serialised GET /api/teachers body (`{"data":[...]}`). Cached as the
     * final JSON string so a cache hit is sent without parse/stringify.
     */
    listJson(): Promise<string> {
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
      // A new teacher has no class yet, so 'classes:list' (which embeds teacher
      // names) is unaffected. A future teacher update/delete must invalidate both.
      await cache.invalidate(TEACHERS_LIST_CACHE_KEY)
      return teacher
    },
  }
}

export type TeachersService = ReturnType<typeof createTeachersService>
