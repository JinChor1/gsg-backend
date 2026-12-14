import type { Redis } from 'ioredis'
import { pino } from 'pino'
import { createCache } from '../../lib/cache.js'
import { HttpError } from '../../lib/http-error.js'
import { pgDriverError, pgUniqueViolation } from '../../test/fake-db.js'
import { createFakeRedis } from '../../test/test-app.js'
import type { TeachersRepository } from './teachers.repository.js'
import type { CreateTeacherInput, Teacher } from './teachers.schema.js'
import {
  createTeachersService,
  TEACHERS_AVAILABLE_CACHE_KEY,
  TEACHERS_EMAIL_UNIQUE,
  TEACHERS_LIST_CACHE_KEY,
} from './teachers.service.js'

const mary: CreateTeacherInput = {
  name: 'Mary',
  subject: 'Mathematics',
  email: 'teachermary@gmail.com',
  contactNumber: '68129414',
}
const john: CreateTeacherInput = {
  name: 'John',
  subject: 'English Language',
  email: 'john@example.com',
  contactNumber: '91234567',
}

const flush = () => new Promise((r) => setImmediate(r)) // let fire-and-forget cache writes settle

function setup() {
  const repo = {
    list: jest.fn<Promise<Teacher[]>, []>(async () => [mary]),
    listAvailable: jest.fn<Promise<Teacher[]>, []>(async () => [john]),
    create: jest.fn<Promise<Teacher>, [Teacher]>(async (input) => ({ ...input })),
  }
  const redis = createFakeRedis()
  const cache = createCache(redis as unknown as Redis, pino({ level: 'silent' }), 60)
  const service = createTeachersService({ repo: repo as TeachersRepository, cache })
  return { repo, redis, service }
}

/** Bare driver (node-postgres) error. */
function pgError(code: string, constraint?: string) {
  return Object.assign(new Error('pg error'), { code, constraint })
}

describe('teachersService.listJson', () => {
  it('loads from the repository on a miss and caches the serialised body under teachers:list', async () => {
    const { repo, redis, service } = setup()
    const body = await service.listJson()
    expect(body).toBe(JSON.stringify({ data: [mary] }))
    expect(JSON.parse(body)).toEqual({ data: [mary] })
    await flush()
    expect(repo.list).toHaveBeenCalledTimes(1)
    expect(TEACHERS_LIST_CACHE_KEY).toBe('teachers:list')
    expect(redis.store.get(TEACHERS_LIST_CACHE_KEY)).toBe(body)
  })

  it('returns the stored string as-is on a hit without hitting the repository', async () => {
    const { repo, redis, service } = setup()
    const stored = '{"data":[{"name":"Cached"}]}'
    redis.store.set(TEACHERS_LIST_CACHE_KEY, stored)
    await expect(service.listJson()).resolves.toBe(stored)
    expect(repo.list).not.toHaveBeenCalled()
  })

  it('serves the second call from cache', async () => {
    const { repo, service } = setup()
    const first = await service.listJson()
    await flush()
    await expect(service.listJson()).resolves.toBe(first)
    expect(repo.list).toHaveBeenCalledTimes(1)
  })

  it('serialises an empty list as {"data":[]}', async () => {
    const { repo, service } = setup()
    repo.list.mockResolvedValueOnce([])
    await expect(service.listJson()).resolves.toBe('{"data":[]}')
  })

  it('propagates repository errors', async () => {
    const { repo, service } = setup()
    const boom = new Error('db down')
    repo.list.mockRejectedValueOnce(boom)
    await expect(service.listJson()).rejects.toBe(boom)
  })

  it('available: false is the full list under teachers:list', async () => {
    const { repo, redis, service } = setup()
    await expect(service.listJson({ available: false })).resolves.toBe(
      JSON.stringify({ data: [mary] }),
    )
    await flush()
    expect(repo.list).toHaveBeenCalledTimes(1)
    expect(repo.listAvailable).not.toHaveBeenCalled()
    expect([...redis.store.keys()]).toEqual([TEACHERS_LIST_CACHE_KEY])
  })
})

describe('teachersService.listJson({ available: true })', () => {
  it('loads available teachers and caches them under their own key, teachers:available', async () => {
    const { repo, redis, service } = setup()
    const body = await service.listJson({ available: true })
    expect(body).toBe(JSON.stringify({ data: [john] }))
    await flush()
    expect(TEACHERS_AVAILABLE_CACHE_KEY).toBe('teachers:available')
    expect(repo.listAvailable).toHaveBeenCalledTimes(1)
    expect(repo.list).not.toHaveBeenCalled()
    expect([...redis.store.keys()]).toEqual([TEACHERS_AVAILABLE_CACHE_KEY])
    expect(redis.store.get(TEACHERS_AVAILABLE_CACHE_KEY)).toBe(body)
  })

  it('serves a hit as-is without hitting the repository', async () => {
    const { repo, redis, service } = setup()
    const stored = '{"data":[{"name":"Cached"}]}'
    redis.store.set(TEACHERS_AVAILABLE_CACHE_KEY, stored)
    await expect(service.listJson({ available: true })).resolves.toBe(stored)
    expect(repo.listAvailable).not.toHaveBeenCalled()
  })

  it('keeps the two variants apart: a cached full list never answers an available request', async () => {
    const { repo, service } = setup()
    await service.listJson()
    await flush()
    await expect(service.listJson({ available: true })).resolves.toBe(
      JSON.stringify({ data: [john] }),
    )
    await flush()
    await expect(service.listJson()).resolves.toBe(JSON.stringify({ data: [mary] }))
    expect(repo.list).toHaveBeenCalledTimes(1)
    expect(repo.listAvailable).toHaveBeenCalledTimes(1)
  })

  it('collapses concurrent misses into one query (single-flight)', async () => {
    const { repo, service } = setup()
    const bodies = await Promise.all([
      service.listJson({ available: true }),
      service.listJson({ available: true }),
      service.listJson({ available: true }),
    ])
    expect(new Set(bodies).size).toBe(1)
    expect(repo.listAvailable).toHaveBeenCalledTimes(1)
  })

  it('does not re-cache a list loaded before a concurrent create (generation guard)', async () => {
    const { repo, redis, service } = setup()
    let release!: (rows: Teacher[]) => void
    repo.listAvailable.mockImplementationOnce(
      () => new Promise<Teacher[]>((resolve) => (release = resolve)),
    )
    const stale = service.listJson({ available: true })
    await flush()
    await service.create(john) // invalidates while the load is in flight
    release([mary])
    await expect(stale).resolves.toBe(JSON.stringify({ data: [mary] }))
    await flush()
    expect(redis.store.has(TEACHERS_AVAILABLE_CACHE_KEY)).toBe(false)
  })

  it('propagates repository errors', async () => {
    const { repo, service } = setup()
    const boom = new Error('db down')
    repo.listAvailable.mockRejectedValueOnce(boom)
    await expect(service.listJson({ available: true })).rejects.toBe(boom)
  })
})

describe('teachersService.create', () => {
  it('creates via the repository and returns the created teacher', async () => {
    const { repo, service } = setup()
    await expect(service.create(john)).resolves.toEqual(john)
    expect(repo.create).toHaveBeenCalledWith(john)
  })

  it('invalidates both teacher list caches in one DEL so the next lists reload', async () => {
    const { repo, redis, service } = setup()
    await service.listJson()
    await service.listJson({ available: true })
    await flush()
    expect(redis.store.has(TEACHERS_LIST_CACHE_KEY)).toBe(true)
    expect(redis.store.has(TEACHERS_AVAILABLE_CACHE_KEY)).toBe(true)

    await service.create(john)
    expect(redis.del).toHaveBeenCalledTimes(1)
    expect(redis.del).toHaveBeenCalledWith(TEACHERS_LIST_CACHE_KEY, TEACHERS_AVAILABLE_CACHE_KEY)
    expect(redis.store.has(TEACHERS_LIST_CACHE_KEY)).toBe(false)
    expect(redis.store.has(TEACHERS_AVAILABLE_CACHE_KEY)).toBe(false)

    repo.listAvailable.mockResolvedValueOnce([john])
    await service.listJson({ available: true })
    expect(repo.listAvailable).toHaveBeenCalledTimes(2)

    repo.list.mockResolvedValueOnce([mary, john])
    await expect(service.listJson()).resolves.toBe(JSON.stringify({ data: [mary, john] }))
    expect(repo.list).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['top-level pg error', pgError('23505', TEACHERS_EMAIL_UNIQUE)],
    [
      'pg error wrapped in .cause (DrizzleQueryError)',
      pgUniqueViolation(TEACHERS_EMAIL_UNIQUE, ['John', 'English', 'john@example.com', '91234567']),
    ],
  ])('maps a duplicate email (%s) to 409 HttpError', async (_label, err) => {
    const { repo, redis, service } = setup()
    repo.create.mockRejectedValueOnce(err)
    const result = service.create(john)
    await expect(result).rejects.toBeInstanceOf(HttpError)
    await expect(result).rejects.toMatchObject({
      status: 409,
      message: 'A teacher with email john@example.com already exists',
    })
    expect(redis.del).not.toHaveBeenCalled()
  })

  it.each([
    ['generic error', new Error('connection reset')],
    ['unique violation on another constraint', pgError('23505', 'some_other_unique')],
    ['wrapped unique violation on another constraint', pgUniqueViolation('some_other_unique')],
    ['wrapped other pg error code', pgDriverError('22021')],
    ['other pg error code', pgError('23502', TEACHERS_EMAIL_UNIQUE)],
  ])('rethrows other errors unchanged (%s) without invalidating', async (_label, err) => {
    const { repo, redis, service } = setup()
    repo.create.mockRejectedValueOnce(err)
    await expect(service.create(john)).rejects.toBe(err)
    expect(redis.del).not.toHaveBeenCalled()
  })
})
