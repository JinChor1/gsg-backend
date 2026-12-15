import { z } from 'zod'
import { bodyObjectError, displayText, emailField, requiredString } from '../../lib/zod-fields.js'

export const SG_CONTACT_NUMBER = /^[689]\d{7}$/

/** Accepted subjects, in display order (matches the frontend dropdown). */
export const SUBJECTS = [
  'English Language',
  'Mother Tongue Language',
  'Mathematics',
  'Science',
  'Art',
  'Music',
  'Physical Education',
  'Social Studies',
  'Character and Citizenship Education',
] as const

export type Subject = (typeof SUBJECTS)[number]

/** POST /api/teachers body. Unknown keys are stripped (z.object default). */
export const createTeacherBody = z.object(
  {
    name: displayText(),
    subject: requiredString()
      .trim()
      .pipe(z.enum(SUBJECTS, { error: `Must be one of ${SUBJECTS.join(', ')}` })),
    email: emailField(),
    contactNumber: requiredString()
      .trim()
      .regex(SG_CONTACT_NUMBER, 'Must be an 8-digit Singapore number starting with 6, 8 or 9'),
  },
  bodyObjectError,
)

export type CreateTeacherInput = z.output<typeof createTeacherBody>

/** Public teacher shape (list item and POST response). */
export type Teacher = {
  name: string
  subject: string
  email: string
  contactNumber: string
}

/**
 * GET /api/teachers query. `available=true` lists only teachers who are not yet
 * a form teacher; `false` or absent lists all. Unknown parameters are ignored.
 */
export const listTeachersQuery = z.object({
  available: z
    .enum(['true', 'false'], { error: 'Must be true or false' })
    .optional()
    .transform((value) => value === 'true'),
})

export type ListTeachersQuery = z.output<typeof listTeachersQuery>
