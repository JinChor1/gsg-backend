import { existsSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import type { Database } from './client.js'
import {
  describeError,
  MIGRATIONS_SCHEMA,
  MIGRATIONS_TABLE,
  resolveMigrationsFolder,
  runMigrations,
} from './migrations.js'

jest.mock('drizzle-orm/node-postgres/migrator', () => ({
  migrate: jest.fn().mockResolvedValue(undefined),
}))

const repoRoot = path.resolve(__dirname, '..', '..')
const urlOf = (...segments: string[]) => pathToFileURL(path.join(repoRoot, ...segments)).href

describe('resolveMigrationsFolder', () => {
  it('finds the committed drizzle/ folder from the source CLI', () => {
    const folder = resolveMigrationsFolder(urlOf('src', 'db', 'migrate.ts'))
    expect(folder).toBe(path.join(repoRoot, 'drizzle'))
    expect(existsSync(path.join(folder, 'meta', '_journal.json'))).toBe(true)
  })

  it('resolves the same folder from the compiled CLI (dist/db/migrate.js)', () => {
    expect(resolveMigrationsFolder(urlOf('dist', 'db', 'migrate.js'))).toBe(
      path.join(repoRoot, 'drizzle'),
    )
  })
})

describe('runMigrations', () => {
  it("uses drizzle-kit's journal table so both tools share one history", async () => {
    const db = {} as Database
    await runMigrations(db, '/app/drizzle')
    expect(migrate).toHaveBeenCalledWith(db, {
      migrationsFolder: '/app/drizzle',
      migrationsTable: '__drizzle_migrations',
      migrationsSchema: 'drizzle',
    })
    expect([MIGRATIONS_TABLE, MIGRATIONS_SCHEMA]).toEqual(['__drizzle_migrations', 'drizzle'])
  })
})

describe('describeError', () => {
  it('uses the error message', () => {
    expect(describeError(new Error('password authentication failed'))).toBe(
      'password authentication failed',
    )
  })

  it('unwraps an empty AggregateError (pg connecting to localhost)', () => {
    const refused = (address: string) =>
      Object.assign(new Error(`connect ECONNREFUSED ${address}`), { code: 'ECONNREFUSED' })
    const err = new AggregateError([refused('::1:1'), refused('127.0.0.1:1')], '')
    expect(describeError(err)).toBe('connect ECONNREFUSED ::1:1; connect ECONNREFUSED 127.0.0.1:1')
  })

  it('describes a Drizzle query error by its driver cause, without the SQL params', () => {
    const err = Object.assign(new Error('Failed query: insert ...\nparams: secret'), {
      query: 'insert ...',
      params: ['secret'],
      cause: new Error('relation "teachers" already exists'),
    })
    expect(describeError(err)).toBe('relation "teachers" already exists')
  })

  it('falls back to the error code, then the name, then String()', () => {
    expect(describeError(Object.assign(new Error(''), { code: 'ECONNRESET' }))).toBe('ECONNRESET')
    expect(describeError(new TypeError(''))).toBe('TypeError')
    expect(describeError('boom')).toBe('boom')
  })
})
