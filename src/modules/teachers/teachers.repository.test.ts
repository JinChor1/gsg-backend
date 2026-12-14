import { drizzle } from 'drizzle-orm/node-postgres'
import * as schema from '../../db/schema.js'
import { createTeachersRepository } from './teachers.repository.js'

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
  return { repo: createTeachersRepository(db), queries }
}

const kenRow = ['Ken', 'Mother Tongue Language', 'teacherken@gmail.com', '61824191']
const ken = {
  name: 'Ken',
  subject: 'Mother Tongue Language',
  email: 'teacherken@gmail.com',
  contactNumber: '61824191',
}

describe('teachersRepository.list', () => {
  it('selects the public columns of every teacher ordered by id', async () => {
    const { repo, queries } = setup([kenRow])
    await expect(repo.list()).resolves.toEqual([ken])
    expect(queries).toEqual([
      {
        text:
          'select "name", "subject", "email", "contact_number" from "teachers" ' +
          'order by "teachers"."id" asc',
        values: [],
      },
    ])
  })
})

describe('teachersRepository.listAvailable', () => {
  it('runs one NOT EXISTS anti-join on classes.form_teacher_id, ordered by id', async () => {
    const { repo, queries } = setup([kenRow])
    await expect(repo.listAvailable()).resolves.toEqual([ken])
    expect(queries).toEqual([
      {
        text:
          'select "name", "subject", "email", "contact_number" from "teachers" ' +
          'where not exists (select 1 from "classes" where "classes"."form_teacher_id" = "teachers"."id") ' +
          'order by "teachers"."id" asc',
        values: [],
      },
    ])
  })
})
