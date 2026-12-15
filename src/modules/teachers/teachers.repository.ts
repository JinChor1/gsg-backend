import { asc, eq, notExists, sql } from 'drizzle-orm'
import type { Database } from '../../db/client.js'
import { classes, teachers } from '../../db/schema.js'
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

    /**
     * Teachers who are not the form teacher of any class, oldest first. One
     * anti-join; the NOT EXISTS probe uses the classes_form_teacher_unique index.
     */
    listAvailable(): Promise<Teacher[]> {
      return db
        .select(teacherColumns)
        .from(teachers)
        .where(
          notExists(
            db
              .select({ one: sql`1` })
              .from(classes)
              .where(eq(classes.formTeacherId, teachers.id)),
          ),
        )
        .orderBy(asc(teachers.id))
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
