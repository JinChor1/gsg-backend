import { SUBJECTS, createTeacherBody, listTeachersQuery } from './teachers.schema.js'

const valid = {
  name: 'Mary',
  subject: 'Mathematics',
  email: 'teachermary@gmail.com',
  contactNumber: '68129414',
}

/** First issue as "<path>|<message>" for compact assertions. */
function firstIssue(input: unknown) {
  const result = createTeacherBody.safeParse(input)
  if (result.success) throw new Error(`expected failure, got ${JSON.stringify(result.data)}`)
  const issue = result.error.issues[0]
  return `${issue?.path.join('.')}|${issue?.message}`
}

const CONTACT_MSG = 'Must be an 8-digit Singapore number starting with 6, 8 or 9'
const SUBJECT_MSG =
  'Must be one of English Language, Mother Tongue Language, Mathematics, Science, Art, Music, ' +
  'Physical Education, Social Studies, Character and Citizenship Education'

describe('createTeacherBody — valid input', () => {
  it('accepts the spec example unchanged', () => {
    expect(createTeacherBody.parse(valid)).toEqual(valid)
  })

  it.each([
    ['trims name and subject', { name: '  Mary  ', subject: '\tMathematics\n' }, {}],
    [
      'trims and lower-cases email',
      { email: '  TeacherMary@GMAIL.com ' },
      { email: 'teachermary@gmail.com' },
    ],
    ['trims contact number', { contactNumber: ' 68129414 ' }, {}],
    ['strips unknown keys', { id: 99, createdAt: 'x', extra: true }, {}],
  ])('%s', (_label, patch, expectedPatch) => {
    expect(createTeacherBody.parse({ ...valid, ...patch })).toEqual({
      ...valid,
      ...expectedPatch,
    })
  })

  it('lists the 9 subjects in display order', () => {
    expect(SUBJECTS).toEqual([
      'English Language',
      'Mother Tongue Language',
      'Mathematics',
      'Science',
      'Art',
      'Music',
      'Physical Education',
      'Social Studies',
      'Character and Citizenship Education',
    ])
  })

  it.each(SUBJECTS)('accepts subject %p', (subject) => {
    expect(createTeacherBody.parse({ ...valid, subject }).subject).toBe(subject)
  })

  it.each([
    [' Science ', 'Science'],
    ['\tCharacter and Citizenship Education\n', 'Character and Citizenship Education'],
  ])('trims subject %p', (subject, expected) => {
    expect(createTeacherBody.parse({ ...valid, subject }).subject).toBe(expected)
  })

  it.each([
    ['name', 'a'.repeat(100)],
    ['email', `${'a'.repeat(64)}@${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(57)}.com`],
  ])('accepts %s at the maximum length', (field, value) => {
    expect(value.length).toBeLessThanOrEqual(field === 'email' ? 254 : 100)
    expect(createTeacherBody.parse({ ...valid, [field]: value })).toHaveProperty(field, value)
  })

  it.each(['68129414', '91234567', '81234567'])('accepts contact number %s', (contactNumber) => {
    expect(createTeacherBody.parse({ ...valid, contactNumber }).contactNumber).toBe(contactNumber)
  })

  it.each(['a@b.co', 'first.last+tag@sub.example.org', 'UPPER@EXAMPLE.COM'])(
    'accepts email %s',
    (email) => {
      expect(createTeacherBody.parse({ ...valid, email }).email).toBe(email.toLowerCase())
    },
  )
})

describe('createTeacherBody — invalid fields', () => {
  const fields = ['name', 'subject', 'email', 'contactNumber'] as const

  it.each(fields)('%s missing → Required', (field) => {
    const { [field]: _omit, ...rest } = valid
    expect(firstIssue(rest)).toBe(`${field}|Required`)
  })

  it.each(
    fields.flatMap((field) =>
      [123, null, true, ['x'], { v: 'x' }].map((value) => [field, value] as const),
    ),
  )('%s = %p → Must be a string', (field, value) => {
    expect(firstIssue({ ...valid, [field]: value })).toBe(`${field}|Must be a string`)
  })

  it.each(['', '   '])('name = %p → Must not be empty', (name) => {
    expect(firstIssue({ ...valid, name })).toBe('name|Must not be empty')
  })

  it('name longer than 100 → max message', () => {
    expect(firstIssue({ ...valid, name: 'a'.repeat(101) })).toBe(
      'name|Must be at most 100 characters',
    )
  })

  it.each([
    'mathematics',
    'MATHEMATICS',
    'English',
    'Maths',
    'Math',
    'Mother Tongue',
    'Chinese',
    'PE',
    'Physical  Education',
    'Character & Citizenship Education',
    'History',
    'a',
    'a'.repeat(101),
    '',
    ' \t ',
    'Science\u200b',
    'Sci\u0000ence',
  ])('subject %p → one-of message', (subject) => {
    expect(firstIssue({ ...valid, subject })).toBe(`subject|${SUBJECT_MSG}`)
  })

  it('subject one-of message matches the full list', () => {
    expect(SUBJECT_MSG).toBe(`Must be one of ${SUBJECTS.join(', ')}`)
  })

  it('email longer than 254 → max message', () => {
    const email = `${'a'.repeat(64)}@${'b'.repeat(186)}.com` // 255 chars
    expect(email).toHaveLength(255)
    expect(firstIssue({ ...valid, email })).toBe('email|Must be at most 254 characters')
  })

  it.each([
    '',
    '   ',
    'nope',
    'mary@',
    '@gmail.com',
    'mary@gmail',
    'mary gmail@gmail.com',
    'mary@@gmail.com',
    'mary@gmail..com',
  ])('email %p → Invalid email address', (email) => {
    expect(firstIssue({ ...valid, email })).toBe('email|Invalid email address')
  })

  it.each([
    '58129414',
    '78129414',
    '6812941',
    '681294145',
    '6812-9414',
    '6812 9414',
    '+6568129414',
    '6568129414',
    'abcdefgh',
    '',
  ])('contactNumber %p → Singapore number message', (contactNumber) => {
    expect(firstIssue({ ...valid, contactNumber })).toBe(`contactNumber|${CONTACT_MSG}`)
  })

  it('reports the first failing field in declaration order', () => {
    expect(firstIssue({})).toBe('name|Required')
  })
})

const CONTROL_MSG = 'Must not contain control or invisible characters'

describe('createTeacherBody — unicode handling (name)', () => {
  it.each([
    ['zero-width space only', '​'],
    ['zero-width space inside', 'Ma​ry'],
    ['NUL inside', 'Ma\u0000ry'],
    ['ANSI escape', '\u001b[31mMary\u001b[0m'],
    ['RTL override', 'Mary‮txt.exe'],
    ['newline inside', 'Ma\nry'],
    ['tab inside', 'Ma\try'],
    ['DEL', 'Mary\u007f'],
    ['byte-order mark inside', 'Ma﻿ry'],
    ['soft hyphen', 'Ma­ry'],
  ])('%s → control/invisible message', (_label, value) => {
    expect(firstIssue({ ...valid, name: value })).toBe(`name|${CONTROL_MSG}`)
  })

  it('Hangul filler only → Must contain visible characters', () => {
    expect(firstIssue({ ...valid, name: '\u3164' })).toBe('name|Must contain visible characters')
    expect(firstIssue({ ...valid, name: '\u2800 \uFFA0' })).toBe(
      'name|Must contain visible characters',
    )
  })

  it('trims surrounding whitespace (incl. newlines) before the control check', () => {
    expect(createTeacherBody.parse({ ...valid, name: '\n Mary \r\n' }).name).toBe('Mary')
    // String.prototype.trim treats a leading BOM as whitespace.
    expect(createTeacherBody.parse({ ...valid, name: '﻿Mary' }).name).toBe('Mary')
  })

  it.each([
    ['combining accent', 'José', 'José'],
    ['Hangul jamo', '한', '한'],
  ])('NFC-normalises %s', (_label, input, expected) => {
    expect(createTeacherBody.parse({ ...valid, name: input }).name).toBe(expected)
  })

  it('applies the 100-character limit after NFC normalisation', () => {
    // 100 × "e + combining acute" is 200 code units but 100 after NFC.
    const out = createTeacherBody.parse({ ...valid, name: 'é'.repeat(100) })
    expect(out.name).toBe('é'.repeat(100))
  })

  it.each([
    'José Martínez',
    'Zoë Ñúñez-O’Brien',
    '陈小明',
    'تامر',
    'Владимир',
    'Nguyễn Văn An',
    "Mary-Jane O'Neil Jr.",
  ])('accepts %p', (name) => {
    expect(createTeacherBody.parse({ ...valid, name }).name).toBe(name)
  })
})

describe('createTeacherBody — non-object bodies', () => {
  it('undefined → Request body is required', () => {
    expect(firstIssue(undefined)).toBe('|Request body is required')
  })

  it.each([null, [], [valid], 'Mary', 42, true])(
    '%p → Request body must be a JSON object',
    (body) => {
      expect(firstIssue(body)).toBe('|Request body must be a JSON object')
    },
  )
})

describe('listTeachersQuery', () => {
  it.each<[string, Record<string, unknown>, boolean]>([
    ['absent', {}, false],
    ['available=true', { available: 'true' }, true],
    ['available=false', { available: 'false' }, false],
    ['unknown params are ignored', { foo: 'bar', page: '2' }, false],
    ['unknown params next to available=true', { available: 'true', foo: 'bar' }, true],
  ])('%s', (_label, query, available) => {
    expect(listTeachersQuery.parse(query)).toEqual({ available })
  })

  it.each<[string, unknown]>([
    ['empty string', ''],
    ['upper case', 'TRUE'],
    ['1', '1'],
    ['yes', 'yes'],
    ['padded', ' true'],
    ['repeated parameter (array)', ['true', 'true']],
    ['nested object', { x: 'true' }],
  ])('rejects %s with "Must be true or false"', (_label, available) => {
    const result = listTeachersQuery.safeParse({ available })
    expect(result.success).toBe(false)
    expect(result.error?.issues[0]).toMatchObject({
      path: ['available'],
      message: 'Must be true or false',
    })
  })
})
