import { drizzle } from 'drizzle-orm/node-postgres'
import * as schema from '../../db/schema.js'
import { createClassesRepository } from './classes.repository.js'

/**
 * Real Drizzle over a capturing node-postgres client: pins the exact SQL the
 * repository sends (one statement per call, parameterised) without a database.
 */
function setup(rows: unknown[][]) {
  const queries: Array<{ text: string; values: unknown[] }> = []
  const client = {
    query: jest.fn(async (q: { text: string }, values: unknown[] = []) => {
      queries.push({ text: q.text, values })
      return { rows, fields: [] }
    }),
  }
  const db = drizzle(client as never, { schema, casing: 'snake_case' })
  return { repo: createClassesRepository(db), queries }
}

describe('classesRepository.create', () => {
  it('runs a single INSERT that resolves the teacher by email in a subquery', async () => {
    const { repo, queries } = setup([['Primary 1', 'Class 1A', 'Mary']])
    await expect(
      repo.create({ level: 'Primary 1', name: 'Class 1A', teacherEmail: 'mary@example.com' }),
    ).resolves.toEqual({ level: 'Primary 1', name: 'Class 1A', formTeacher: { name: 'Mary' } })

    expect(queries).toEqual([
      {
        text:
          'insert into "classes" ("id", "level", "name", "form_teacher_id", "created_at") ' +
          'values (default, $1, $2, (select "id" from "teachers" where "teachers"."email" = $3), default) ' +
          'returning "level", "name", (select "name" from "teachers" where "teachers"."id" = "classes"."form_teacher_id")',
        values: ['Primary 1', 'Class 1A', 'mary@example.com'],
      },
    ])
  })

  it('keeps hostile input in bound parameters, never in the SQL text', async () => {
    const { repo, queries } = setup([['Primary 1', "x'); drop table classes;--", 'Mary']])
    const evil = "x'); drop table classes;--"
    await repo.create({ level: 'Primary 1', name: evil, teacherEmail: "a'or'1'='1@x.co" })
    expect(queries[0]?.text).not.toContain('drop table')
    expect(queries[0]?.values).toEqual(['Primary 1', evil, "a'or'1'='1@x.co"])
  })

  it('throws when RETURNING yields no row', async () => {
    const { repo } = setup([])
    await expect(
      repo.create({ level: 'Primary 1', name: 'Class 1A', teacherEmail: 'mary@example.com' }),
    ).rejects.toThrow('Insert into classes returned no row')
  })
})

describe('classesRepository.list', () => {
  it('runs one inner-join query ordered by class id and maps rows to the API shape', async () => {
    const { repo, queries } = setup([
      ['Primary 1', 'Class 1A', 'Mary'],
      ['Primary 2', 'Class 2B', 'John'],
    ])
    await expect(repo.list()).resolves.toEqual([
      { level: 'Primary 1', name: 'Class 1A', formTeacher: { name: 'Mary' } },
      { level: 'Primary 2', name: 'Class 2B', formTeacher: { name: 'John' } },
    ])
    expect(queries).toEqual([
      {
        text:
          'select "classes"."level", "classes"."name", "teachers"."name" from "classes" ' +
          'inner join "teachers" on "teachers"."id" = "classes"."form_teacher_id" ' +
          'order by "classes"."id" asc',
        values: [],
      },
    ])
  })
})
