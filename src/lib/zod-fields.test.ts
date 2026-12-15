import { z } from 'zod'
import { bodyObjectError, displayText, emailField, requiredString } from './zod-fields.js'

/** First issue message, or the parsed value on success. */
function run(schema: z.ZodType, input: unknown) {
  const result = schema.safeParse(input)
  return result.success ? { ok: result.data } : { error: result.error.issues[0]?.message }
}

describe('requiredString', () => {
  it('accepts any string unchanged (no trimming or length rules)', () => {
    expect(run(requiredString(), '')).toEqual({ ok: '' })
    expect(run(requiredString(), '  x ')).toEqual({ ok: '  x ' })
  })

  it('reports Required when undefined', () => {
    expect(run(requiredString(), undefined)).toEqual({ error: 'Required' })
  })

  it.each([null, 0, false, [], {}])('reports Must be a string for %p', (input) => {
    expect(run(requiredString(), input)).toEqual({ error: 'Must be a string' })
  })
})

describe('displayText', () => {
  it.each([
    ['trims', '  Mary  ', 'Mary'],
    ['NFC-normalises', 'José', 'José'],
    ['keeps inner spaces and punctuation', "Mary-Jane O'Neil", "Mary-Jane O'Neil"],
    ['allows exactly 100 characters', 'a'.repeat(100), 'a'.repeat(100)],
    ['counts length after NFC', 'é'.repeat(100), 'é'.repeat(100)],
  ])('%s', (_label, input, expected) => {
    expect(run(displayText(), input)).toEqual({ ok: expected })
  })

  it.each([
    ['missing', undefined, 'Required'],
    ['non-string', 1, 'Must be a string'],
    ['empty', '', 'Must not be empty'],
    ['whitespace only', ' \n\t ', 'Must not be empty'],
    ['101 characters', 'a'.repeat(101), 'Must be at most 100 characters'],
    ['NUL', 'a\u0000b', 'Must not contain control or invisible characters'],
    ['zero-width space', '​', 'Must not contain control or invisible characters'],
    ['bidi override', 'a‮b', 'Must not contain control or invisible characters'],
  ])('%s → %s', (_label, input, message) => {
    expect(run(displayText(), input)).toEqual({ error: message })
  })
})

describe('displayText — visible characters', () => {
  const VISIBLE_MSG = 'Must contain visible characters'

  it.each([
    ['Hangul filler U+3164', '\u3164'],
    ['Braille blank U+2800', '\u2800'],
    ['Hangul choseong filler U+115F', '\u115F'],
    ['Hangul jungseong filler U+1160', '\u1160'],
    ['halfwidth Hangul filler U+FFA0', '\uFFA0'],
    ['several fillers', '\u3164\u3164\u2800'],
    ['fillers mixed with spaces', '\u3164 \u2800 \uFFA0'],
    ['fillers with inner no-break space', '\u3164\u00A0\u3164'],
  ])('%s only → %s', (_label, input) => {
    expect(run(displayText(), input)).toEqual({ error: VISIBLE_MSG })
  })

  it.each([
    ['filler next to a letter', '\u3164A'],
    ['Braille blank next to a letter', 'A\u2800'],
    ['Braille pattern with dots', '\u2801'],
    ['Hangul syllable', '\uD55C'],
    ['single digit', '1'],
  ])('accepts %s', (_label, input) => {
    expect(run(displayText(), input)).toEqual({ ok: input })
  })

  it('checks control characters before visibility', () => {
    expect(run(displayText(), '\u3164\u200B')).toEqual({
      error: 'Must not contain control or invisible characters',
    })
  })
})

describe('emailField', () => {
  it('trims and lower-cases before validating', () => {
    expect(run(emailField(), '  Mary@Example.COM ')).toEqual({ ok: 'mary@example.com' })
  })

  it('allows 254 characters and rejects 255', () => {
    const at254 = `${'a'.repeat(64)}@${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(57)}.com`
    expect(at254).toHaveLength(254)
    expect(run(emailField(), at254)).toEqual({ ok: at254 })
    expect(run(emailField(), `${'a'.repeat(64)}@${'b'.repeat(186)}.com`)).toEqual({
      error: 'Must be at most 254 characters',
    })
  })

  it.each([
    ['missing', undefined, 'Required'],
    ['non-string', 42, 'Must be a string'],
    ['empty', '', 'Invalid email address'],
    ['no domain', 'mary@', 'Invalid email address'],
    ['no at-sign', 'mary.example.com', 'Invalid email address'],
  ])('%s → %s', (_label, input, message) => {
    expect(run(emailField(), input)).toEqual({ error: message })
  })
})

describe('bodyObjectError', () => {
  const schema = z.object({ a: z.string() }, bodyObjectError)

  it('reports a missing body', () => {
    expect(run(schema, undefined)).toEqual({ error: 'Request body is required' })
  })

  it.each([null, [], 'x', 1])('reports a non-object body (%p)', (input) => {
    expect(run(schema, input)).toEqual({ error: 'Request body must be a JSON object' })
  })

  it('does not affect field-level errors', () => {
    expect(run(schema, {})).not.toEqual({ error: 'Request body must be a JSON object' })
  })
})
