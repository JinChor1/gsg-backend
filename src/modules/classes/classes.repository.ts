import { asc, eq, sql } from 'drizzle-orm'
import type { Database } from '../../db/client.js'
import { classes, teachers } from '../../db/schema.js'
import type { CreateClassInput, SchoolClass } from './classes.schema.js'

type ClassRow = { level: string; name: string; formTeacherName: string }

const toSchoolClass = ({ level, name, formTeacherName }: ClassRow): SchoolClass => ({
  level,
  name,
  formTeacher: { name: formTeacherName },
})

export function createClassesRepository(db: Database) {
  return {
    /** All classes with their form teacher's name, oldest first: one query with an inner join. */
    async list(): Promise<SchoolClass[]> {
      const rows = await db
        .select({ level: classes.level, name: classes.name, formTeacherName: teachers.name })
        .from(classes)
        .innerJoin(teachers, eq(teachers.id, classes.formTeacherId))
        .orderBy(asc(classes.id))
      return rows.map(toSchoolClass)
    },

    /**
     * One statement, one round trip:
     *   INSERT INTO classes (…) VALUES ($level, $name,
     *     (SELECT id FROM teachers WHERE email = $email))
     *   RETURNING level, name, (SELECT name FROM teachers WHERE id = form_teacher_id)
     * An unknown email makes the subquery NULL, so the insert fails with a NOT NULL
     * violation on `form_teacher_id`; the service maps that and the unique
     * violations. Throws the driver error.
     */
    async create({ level, name, teacherEmail }: CreateClassInput): Promise<SchoolClass> {
      const teacherId = db
        .select({ id: teachers.id })
        .from(teachers)
        .where(eq(teachers.email, teacherEmail))
      const teacherName = db
        .select({ name: teachers.name })
        .from(teachers)
        .where(eq(teachers.id, classes.formTeacherId))

      const [row] = await db
        .insert(classes)
        .values({ level, name, formTeacherId: sql`${teacherId}` })
        .returning({
          level: classes.level,
          name: classes.name,
          formTeacherName: sql<string>`${teacherName}`,
        })
      if (!row) throw new Error('Insert into classes returned no row')
      return toSchoolClass(row)
    },
  }
}

export type ClassesRepository = ReturnType<typeof createClassesRepository>
