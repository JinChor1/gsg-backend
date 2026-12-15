import { z } from 'zod'

/** String field that reports "Required" when missing and "Must be a string" for other types. */
export function requiredString() {
  return z.string({
    error: (issue) => (issue.input === undefined ? 'Required' : 'Must be a string'),
  })
}

/**
 * No control (Cc: NUL, ESC, newline…) or invisible format (Cf: zero-width,
 * bidi overrides…) characters. Postgres rejects NUL outright, and the others
 * allow blank-looking or visually spoofed names.
 */
const NO_CONTROL_OR_INVISIBLE = /^[^\p{Cc}\p{Cf}]*$/u

/**
 * At least one character that is neither whitespace nor a blank "filler" letter
 * (Hangul fillers, halfwidth Hangul filler, Braille blank). Those are letters
 * (Lo/So), not Cc/Cf, so without this a name could still render as blank.
 */
const HAS_VISIBLE_CHARACTER = /[^\s\u115F\u1160\u3164\uFFA0\u2800]/u

/** Trimmed, NFC-normalised display text of 1–100 visible characters. */
export function displayText() {
  return requiredString()
    .trim()
    .normalize('NFC')
    .min(1, 'Must not be empty')
    .max(100, 'Must be at most 100 characters')
    .regex(NO_CONTROL_OR_INVISIBLE, 'Must not contain control or invisible characters')
    .regex(HAS_VISIBLE_CHARACTER, 'Must contain visible characters')
}

/** Email: trimmed + lower-cased first, then the normalised value is validated. */
export function emailField() {
  return requiredString()
    .trim()
    .toLowerCase()
    .max(254, 'Must be at most 254 characters')
    .pipe(z.email({ error: 'Invalid email address' }))
}

/** Error for a body that is missing or not a JSON object (pass to `z.object`'s params). */
export const bodyObjectError = {
  error: (issue: { input?: unknown }) =>
    issue.input === undefined ? 'Request body is required' : 'Request body must be a JSON object',
}
