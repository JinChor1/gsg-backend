import type { Redis } from 'ioredis'
import { pino } from 'pino'
import { createCache } from '../../lib/cache.js'
import { HttpError } from '../../lib/http-error.js'
import {
  CLASSES_INSERT_SQL,
  pgClassesUniqueViolation,
  pgDriverError,
  pgNotNullViolation,
} from '../../test/fake-db.js'
import { createFakeRedis } from '../../test/test-app.js'
import {
  TEACHERS_AVAILABLE_CACHE_KEY,
  TEACHERS_LIST_CACHE_KEY,
} from '../teachers/teachers.service.js'
import type { ClassesRepository } from './classes.repository.js'
import type { CreateClassInput, SchoolClass } from './classes.schema.js'
import {
  CLASSES_FORM_TEACHER_COLUMN,
  CLASSES_FORM_TEACHER_UNIQUE,
  CLASSES_LEVEL_NAME_UNIQUE,
  CLASSES_LIST_CACHE_KEY,
  createClassesService,
} from './classes.service.js'

const input: CreateClassInput = {
  level: 'Primary 1',
  name: 'Class 1A',
  teacherEmail: 'teachermary@gmail.com',
}
const created: SchoolClass = { level: 'Primary 1', name: 'Class 1A', formTeacher: { name: 'Mary' } }

const flush = () => new Promise((r) => setImmediate(r))

function setup() {
  const repo = {
    list: jest.fn<Promise<SchoolClass[]>, []>(async () => [created]),
    create: jest.fn<Promise<SchoolClass>, [CreateClassInput]>(async () => created),
  }
  const redis = createFakeRedis()
  const cache = createCache(redis as unknown as Redis, pino({ level: 'silent' }), 60)
  const service = createClassesService({ repo: repo as ClassesRepository, cache })
  return { repo, redis, service }
}

/** Bare node-postgres error. */
function pgError(code: string, fields: { constraint?: string; column?: string } = {}) {
  return Object.assign(new Error(`pg ${code}`), { code, ...fields })
}

describe('constants', () => {
  it('match the schema / migration names', () => {
    expect(CLASSES_LIST_CACHE_KEY).toBe('classes:list')
    expect(CLASSES_FORM_TEACHER_UNIQUE).toBe('classes_form_teacher_unique')
    expect(CLASSES_LEVEL_NAME_UNIQUE).toBe('classes_level_name_unique')
    expect(CLASSES_FORM_TEACHER_COLUMN).toBe('form_teacher_id')
  })
})

describe('classesService.listJson', () => {
  it('returns {"data":[...]} and caches that exact string under classes:list', async () => {
    const { repo, redis, service } = setup()
    const body = await service.listJson()
    expect(body).toBe(JSON.stringify({ data: [created] }))
    await flush()
    expect(redis.store.get(CLASSES_LIST_CACHE_KEY)).toBe(body)
    expect(repo.list).toHaveBeenCalledTimes(1)
  })

  it('returns a cached string as-is without hitting the repository', async () => {
    const { repo, redis, service } = setup()
    redis.store.set(CLASSES_LIST_CACHE_KEY, '{"data":["cached"]}')
    await expect(service.listJson()).resolves.toBe('{"data":["cached"]}')
    expect(repo.list).not.toHaveBeenCalled()
  })

  it('serves the second call from cache', async () => {
    const { repo, service } = setup()
    const first = await service.listJson()
    await flush()
    await expect(service.listJson()).resolves.toBe(first)
    expect(repo.list).toHaveBeenCalledTimes(1)
  })

  it('propagates repository errors', async () => {
    const { repo, service } = setup()
    const boom = new Error('db down')
    repo.list.mockRejectedValueOnce(boom)
    await expect(service.listJson()).rejects.toBe(boom)
  })
})

describe('classesService.create', () => {
  it('returns the created class and invalidates the class list and available teachers in one DEL', async () => {
    const { repo, redis, service } = setup()
    redis.store.set(CLASSES_LIST_CACHE_KEY, '{"data":[]}')
    redis.store.set(TEACHERS_AVAILABLE_CACHE_KEY, '{"data":[]}')
    redis.store.set(TEACHERS_LIST_CACHE_KEY, '{"data":[]}')
    await expect(service.create(input)).resolves.toEqual(created)
    expect(repo.create).toHaveBeenCalledWith(input)
    expect(redis.del).toHaveBeenCalledTimes(1)
    expect(redis.del).toHaveBeenCalledWith(CLASSES_LIST_CACHE_KEY, TEACHERS_AVAILABLE_CACHE_KEY)
    expect(redis.store.has(CLASSES_LIST_CACHE_KEY)).toBe(false)
    expect(redis.store.has(TEACHERS_AVAILABLE_CACHE_KEY)).toBe(false)
    // The full teacher list doesn't change when a class is created.
    expect(redis.store.has(TEACHERS_LIST_CACHE_KEY)).toBe(true)
  })

  const params = ['Primary 1', 'Class 1A', 'teachermary@gmail.com']
  const mappings: Array<[string, Error, number, string]> = [
    [
      'unknown teacher (23502 form_teacher_id), top-level',
      pgError('23502', { column: 'form_teacher_id' }),
      400,
      'No teacher with email teachermary@gmail.com',
    ],
    [
      'unknown teacher (23502 form_teacher_id), DrizzleQueryError',
      pgNotNullViolation('form_teacher_id', params),
      400,
      'No teacher with email teachermary@gmail.com',
    ],
    [
      'teacher already a form teacher, top-level',
      pgError('23505', { constraint: 'classes_form_teacher_unique' }),
      409,
      'Teacher teachermary@gmail.com is already the form teacher of another class',
    ],
    [
      'teacher already a form teacher, DrizzleQueryError',
      pgClassesUniqueViolation('classes_form_teacher_unique', params),
      409,
      'Teacher teachermary@gmail.com is already the form teacher of another class',
    ],
    [
      'duplicate level + name, top-level',
      pgError('23505', { constraint: 'classes_level_name_unique' }),
      409,
      'Class Class 1A in Primary 1 already exists',
    ],
    [
      'duplicate level + name, DrizzleQueryError',
      pgClassesUniqueViolation('classes_level_name_unique', params),
      409,
      'Class Class 1A in Primary 1 already exists',
    ],
  ]

  it.each(mappings)('maps %s → %i', async (_label, err, status, message) => {
    const { repo, redis, service } = setup()
    repo.create.mockRejectedValueOnce(err)
    const result = service.create(input)
    await expect(result).rejects.toBeInstanceOf(HttpError)
    await expect(result).rejects.toMatchObject({ status, message })
    expect(redis.del).not.toHaveBeenCalled()
  })

  it.each<[string, unknown]>([
    ['23502 on another column', pgError('23502', { column: 'name' })],
    ['wrapped 23502 on another column', pgNotNullViolation('level')],
    ['23502 without column', pgError('23502')],
    ['23505 on another constraint', pgError('23505', { constraint: 'teachers_email_unique' })],
    ['wrapped 23505 on another constraint', pgClassesUniqueViolation('other_unique')],
    [
      'foreign key violation',
      pgDriverError('23503', {
        query: CLASSES_INSERT_SQL,
        constraint: 'classes_form_teacher_id_teachers_id_fk',
      }),
    ],
    ['generic error', new Error('connection reset')],
  ])('rethrows %s unchanged without invalidating', async (_label, err) => {
    const { repo, redis, service } = setup()
    repo.create.mockRejectedValueOnce(err)
    await expect(service.create(input)).rejects.toBe(err)
    expect(redis.del).not.toHaveBeenCalled()
  })
})
