import { z } from 'zod'

/** String field that reports "Required" when missing and "Must be a string" for other types. */
function requiredString() {
  return z.string({
    error: (issue) => (issue.input === undefined ? 'Required' : 'Must be a string'),
  })
}

export const SG_CONTACT_NUMBER = /^[689]\d{7}$/

/**
 * No control (Cc: NUL, ESC, newline…) or invisible format (Cf: zero-width,
 * bidi overrides…) characters. Postgres rejects NUL outright, and the others
 * allow blank-looking or visually spoofed names.
 */
const NO_CONTROL_OR_INVISIBLE = /^[^\p{Cc}\p{Cf}]*$/u

/** Trimmed, NFC-normalised display text of 1–100 visible characters. */
function displayText() {
  return requiredString()
    .trim()
    .normalize('NFC')
    .min(1, 'Must not be empty')
    .max(100, 'Must be at most 100 characters')
    .regex(NO_CONTROL_OR_INVISIBLE, 'Must not contain control or invisible characters')
}

/** POST /api/teachers body. Unknown keys are stripped (z.object default). */
export const createTeacherBody = z.object(
  {
    name: displayText(),
    subject: displayText(),
    // Trim + lower-case first, then validate the normalised value.
    email: requiredString()
      .trim()
      .toLowerCase()
      .max(254, 'Must be at most 254 characters')
      .pipe(z.email({ error: 'Invalid email address' })),
    contactNumber: requiredString()
      .trim()
      .regex(SG_CONTACT_NUMBER, 'Must be an 8-digit Singapore number starting with 6, 8 or 9'),
  },
  {
    error: (issue) =>
      issue.input === undefined ? 'Request body is required' : 'Request body must be a JSON object',
  },
)

export type CreateTeacherInput = z.output<typeof createTeacherBody>

/** Public teacher shape (list item and POST response). */
export type Teacher = {
  name: string
  subject: string
  email: string
  contactNumber: string
}
