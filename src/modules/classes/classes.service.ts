import type { Cache } from '../../lib/cache.js'
import { HttpError } from '../../lib/http-error.js'
import { isNotNullViolation, isUniqueViolation } from '../../lib/pg-errors.js'
import { TEACHERS_AVAILABLE_CACHE_KEY } from '../teachers/teachers.service.js'
import type { ClassesRepository } from './classes.repository.js'
import type { CreateClassInput, SchoolClass } from './classes.schema.js'

/**
 * Redis key of the cached GET /api/classes payload. The payload embeds teacher
 * names, so any future teacher update/delete must invalidate this key too.
 */
export const CLASSES_LIST_CACHE_KEY = 'classes:list'

export const CLASSES_FORM_TEACHER_UNIQUE = 'classes_form_teacher_unique'
export const CLASSES_LEVEL_NAME_UNIQUE = 'classes_level_name_unique'
/** NULL here on insert means the teacher-email lookup found no teacher. */
export const CLASSES_FORM_TEACHER_COLUMN = 'form_teacher_id'

export type ClassesServiceDeps = {
  repo: ClassesRepository
  cache: Pick<Cache, 'getOrSetRaw' | 'invalidate'>
}

export function createClassesService({ repo, cache }: ClassesServiceDeps) {
  return {
    /**
     * The serialised GET /api/classes body (`{"data":[...]}`). Cached as the
     * final JSON string so a cache hit is sent without parse/stringify.
     */
    listJson(): Promise<string> {
      return cache.getOrSetRaw(CLASSES_LIST_CACHE_KEY, async () =>
        JSON.stringify({ data: await repo.list() }),
      )
    },

    async create(input: CreateClassInput): Promise<SchoolClass> {
      let created: SchoolClass
      try {
        // Teacher lookup and both uniqueness rules are resolved by the single
        // INSERT and the DB indexes (race-safe), not by pre-checks.
        created = await repo.create(input)
      } catch (err) {
        if (isNotNullViolation(err, CLASSES_FORM_TEACHER_COLUMN)) {
          throw HttpError.badRequest(`No teacher with email ${input.teacherEmail}`)
        }
        if (isUniqueViolation(err, CLASSES_FORM_TEACHER_UNIQUE)) {
          throw HttpError.conflict(
            `Teacher ${input.teacherEmail} is already the form teacher of another class`,
          )
        }
        if (isUniqueViolation(err, CLASSES_LEVEL_NAME_UNIQUE)) {
          throw HttpError.conflict(`Class ${input.name} in ${input.level} already exists`)
        }
        throw err
      }
      // The new class's form teacher is no longer available for another class.
      await cache.invalidate(CLASSES_LIST_CACHE_KEY, TEACHERS_AVAILABLE_CACHE_KEY)
      return created
    },
  }
}

export type ClassesService = ReturnType<typeof createClassesService>
