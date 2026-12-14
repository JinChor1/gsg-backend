import { relations } from 'drizzle-orm'
import { integer, pgTable, timestamp, uniqueIndex, varchar } from 'drizzle-orm/pg-core'

// Initial schema draft. Columns map 1:1 to the assignment's API fields.

export const teachers = pgTable(
  'teachers',
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    name: varchar({ length: 100 }).notNull(),
    subject: varchar({ length: 100 }).notNull(),
    email: varchar({ length: 254 }).notNull(),
    contactNumber: varchar('contact_number', { length: 20 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  // Case-insensitive uniqueness is enforced by lower-casing emails before insert.
  (t) => [uniqueIndex('teachers_email_unique').on(t.email)],
)

export const classes = pgTable(
  'classes',
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    level: varchar({ length: 50 }).notNull(),
    name: varchar({ length: 100 }).notNull(),
    formTeacherId: integer('form_teacher_id')
      .notNull()
      .references(() => teachers.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // "A teacher can only be the form teacher of one class" enforced in the DB.
    uniqueIndex('classes_form_teacher_unique').on(t.formTeacherId),
    uniqueIndex('classes_level_name_unique').on(t.level, t.name),
  ],
)

export const teachersRelations = relations(teachers, ({ one }) => ({
  formClass: one(classes, { fields: [teachers.id], references: [classes.formTeacherId] }),
}))

export const classesRelations = relations(classes, ({ one }) => ({
  formTeacher: one(teachers, { fields: [classes.formTeacherId], references: [teachers.id] }),
}))
