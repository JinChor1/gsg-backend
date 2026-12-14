import { z } from 'zod'
import { bodyObjectError, displayText, emailField, requiredString } from '../../lib/zod-fields.js'

/** Accepted class levels, in display order. */
export const CLASS_LEVELS = [
  'Primary 1',
  'Primary 2',
  'Primary 3',
  'Primary 4',
  'Primary 5',
  'Primary 6',
] as const

export type ClassLevel = (typeof CLASS_LEVELS)[number]

/** POST /api/classes body. Unknown keys are stripped (z.object default). */
export const createClassBody = z.object(
  {
    level: requiredString()
      .trim()
      .pipe(z.enum(CLASS_LEVELS, { error: `Must be one of ${CLASS_LEVELS.join(', ')}` })),
    name: displayText(),
    teacherEmail: emailField(),
  },
  bodyObjectError,
)

export type CreateClassInput = z.output<typeof createClassBody>

/** Public class shape (list item and POST response). */
export type SchoolClass = {
  level: string
  name: string
  formTeacher: { name: string }
}
