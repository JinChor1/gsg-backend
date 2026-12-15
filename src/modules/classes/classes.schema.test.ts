import { CLASS_LEVELS, createClassBody } from './classes.schema.js'

const valid = { level: 'Primary 1', name: 'Class 1A', teacherEmail: 'teachermary@gmail.com' }

const LEVEL_MSG = 'Must be one of Primary 1, Primary 2, Primary 3, Primary 4, Primary 5, Primary 6'
const CONTROL_MSG = 'Must not contain control or invisible characters'

/** First issue as "<path>|<message>". */
function firstIssue(input: unknown) {
  const result = createClassBody.safeParse(input)
  if (result.success) throw new Error(`expected failure, got ${JSON.stringify(result.data)}`)
  const issue = result.error.issues[0]
  return `${issue?.path.join('.')}|${issue?.message}`
}

describe('createClassBody — valid input', () => {
  it('accepts the spec example unchanged', () => {
    expect(createClassBody.parse(valid)).toEqual(valid)
  })

  it('lists Primary 1 to Primary 6 in order', () => {
    expect(CLASS_LEVELS).toEqual([
      'Primary 1',
      'Primary 2',
      'Primary 3',
      'Primary 4',
      'Primary 5',
      'Primary 6',
    ])
  })

  it.each(CLASS_LEVELS)('accepts level %p', (level) => {
    expect(createClassBody.parse({ ...valid, level }).level).toBe(level)
  })

  it.each([
    ['trims level', { level: ' Primary 1 ' }, {}],
    ['trims level with tabs/newlines', { level: '\tPrimary 6\n' }, { level: 'Primary 6' }],
    ['trims name', { name: '  Class 1A ' }, {}],
    ['NFC-normalises name', { name: 'Café' }, { name: 'Café' }],
    [
      'trims and lower-cases teacherEmail',
      { teacherEmail: '  TeacherMary@Gmail.COM ' },
      { teacherEmail: 'teachermary@gmail.com' },
    ],
    ['strips unknown keys', { formTeacher: { name: 'x' }, id: 1, teacherId: 3 }, {}],
  ])('%s', (_label, patch, expectedPatch) => {
    expect(createClassBody.parse({ ...valid, ...patch })).toEqual({ ...valid, ...expectedPatch })
  })

  it.each(['a'.repeat(100), '1A', '班级一', 'Élan', 'P1 – Kindness'])('accepts name %p', (name) => {
    expect(createClassBody.parse({ ...valid, name }).name).toBe(name)
  })
})

describe('createClassBody — invalid fields', () => {
  const fields = ['level', 'name', 'teacherEmail'] as const

  it.each(fields)('%s missing → Required', (field) => {
    const { [field]: _omit, ...rest } = valid
    expect(firstIssue(rest)).toBe(`${field}|Required`)
  })

  it.each(fields.flatMap((field) => [1, null, true, ['x'], {}].map((v) => [field, v] as const)))(
    '%s = %p → Must be a string',
    (field, value) => {
      expect(firstIssue({ ...valid, [field]: value })).toBe(`${field}|Must be a string`)
    },
  )

  it.each([
    'primary 1',
    'PRIMARY 1',
    'Primary 0',
    'Primary 7',
    'Primary',
    'Primary1',
    'Primary  1',
    'P1',
    '1',
    'Secondary 1',
    '',
    '   ',
    'Primary 1​',
  ])('level %p → one-of message', (level) => {
    expect(firstIssue({ ...valid, level })).toBe(`level|${LEVEL_MSG}`)
  })

  it.each([
    ['', 'Must not be empty'],
    ['   ', 'Must not be empty'],
    ['a'.repeat(101), 'Must be at most 100 characters'],
    ['1A\u0000', CONTROL_MSG],
    ['1\nA', CONTROL_MSG],
    ['​', CONTROL_MSG],
    ['1A‮', CONTROL_MSG],
    ['\u001b[31m1A', CONTROL_MSG],
    ['\u3164 \u2800', 'Must contain visible characters'],
  ])('name %p → %s', (name, message) => {
    expect(firstIssue({ ...valid, name })).toBe(`name|${message}`)
  })

  it.each([
    ['', 'Invalid email address'],
    ['   ', 'Invalid email address'],
    ['nope', 'Invalid email address'],
    ['mary@', 'Invalid email address'],
    ['mary@gmail', 'Invalid email address'],
    [`${'a'.repeat(64)}@${'b'.repeat(186)}.com`, 'Must be at most 254 characters'],
  ])('teacherEmail %p → %s', (teacherEmail, message) => {
    expect(firstIssue({ ...valid, teacherEmail })).toBe(`teacherEmail|${message}`)
  })

  it('reports the first failing field in declaration order', () => {
    expect(firstIssue({})).toBe('level|Required')
  })
})

describe('createClassBody — non-object bodies', () => {
  it('undefined → Request body is required', () => {
    expect(firstIssue(undefined)).toBe('|Request body is required')
  })

  it.each([null, [], [valid], 'Primary 1', 1, false])(
    '%p → Request body must be a JSON object',
    (body) => {
      expect(firstIssue(body)).toBe('|Request body must be a JSON object')
    },
  )
})
