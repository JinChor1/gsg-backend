import { z } from 'zod'
import { bodyObjectError, displayText, emailField, requiredString } from '../../lib/zod-fields.js'

export const SG_CONTACT_NUMBER = /^[689]\d{7}$/

/** POST /api/teachers body. Unknown keys are stripped (z.object default). */
export const createTeacherBody = z.object(
  {
    name: displayText(),
    subject: displayText(),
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
