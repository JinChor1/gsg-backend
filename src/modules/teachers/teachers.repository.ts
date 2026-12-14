import { asc } from 'drizzle-orm'
import type { Database } from '../../db/client.js'
import { teachers } from '../../db/schema.js'
import type { CreateTeacherInput, Teacher } from './teachers.schema.js'

/** Only the columns exposed by the API. */
const teacherColumns = {
  name: teachers.name,
  subject: teachers.subject,
  email: teachers.email,
  contactNumber: teachers.contactNumber,
}

export function createTeachersRepository(db: Database) {
  return {
    /** All teachers, oldest first. */
    list(): Promise<Teacher[]> {
      return db.select(teacherColumns).from(teachers).orderBy(asc(teachers.id))
    },

    /** Single INSERT ... RETURNING; throws the driver error on constraint violations. */
    async create(input: CreateTeacherInput): Promise<Teacher> {
      const [row] = await db.insert(teachers).values(input).returning(teacherColumns)
      if (!row) throw new Error('Insert into teachers returned no row')
      return row
    },
  }
}

export type TeachersRepository = ReturnType<typeof createTeachersRepository>
