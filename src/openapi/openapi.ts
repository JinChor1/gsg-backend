/**
 * OpenAPI 3.1 description of the API. Request bodies are generated from the
 * same Zod schemas the routes validate with (`z.toJSONSchema`), so the
 * documented rules cannot drift from the real ones. `generate.ts` writes the
 * document to docs/openapi.json; openapi.test.ts replays the documented
 * examples against the real app.
 */
import { z } from 'zod'
import pkg from '../../package.json' with { type: 'json' }
import { RATE_LIMIT_MESSAGE } from '../app.js'
import { CLASS_LEVELS, createClassBody } from '../modules/classes/classes.schema.js'
import {
  SG_CONTACT_NUMBER,
  SUBJECTS,
  createTeacherBody,
  listTeachersQuery,
} from '../modules/teachers/teachers.schema.js'

type Meta = { id?: string; description?: string; examples?: unknown[] }
type JsonObject = Record<string, unknown>

/** Example data from the assignment PDF. */
export const MARY = {
  name: 'Mary',
  subject: 'Mathematics',
  email: 'teachermary@gmail.com',
  contactNumber: '68129414',
}
export const KEN = {
  name: 'Ken',
  subject: 'Mother Tongue Language',
  email: 'teacherken@gmail.com',
  contactNumber: '61824191',
}
export const CLASS_1A = { level: 'Primary 1', name: 'Class 1A', formTeacher: { name: 'Mary' } }
export const CLASS_2B = { level: 'Primary 2', name: 'Class 2B', formTeacher: { name: 'Ken' } }

const TEXT_RULES =
  'Surrounding whitespace is trimmed and the text is NFC-normalised before validation, so ' +
  'the length limits and patterns apply to the normalised value: 1–100 characters, at least ' +
  'one visible character, and no control or invisible (zero-width, bidi) characters.'
const EMAIL_RULES =
  'Trimmed and lower-cased before validation and storage; must then be a valid email address ' +
  'of at most 254 characters.'

/**
 * `.pipe()` keywords that `io: 'input'` drops (it documents only the pipe's
 * input side): the `level`/`subject` enums and the email format/pattern, which are
 * checked after trimming/lower-casing.
 */
const PIPE_OUTPUT_KEYWORDS = ['enum', 'format', 'pattern'] as const

/** Component schemas: request bodies (the real validators) and response shapes. */
function componentSchemas(): Record<string, JsonObject> {
  // Descriptions/examples live in this local registry, so the runtime schemas
  // (and Zod's global registry) stay untouched.
  const registry = z.registry<Meta>()
  const component = <T extends z.ZodType>(schema: T, meta: Meta): T => {
    registry.add(schema as z.ZodType, meta)
    return schema
  }

  // Request bodies: the exact schemas validateBody() uses.
  const teacherFields = createTeacherBody.shape
  component(createTeacherBody, {
    id: 'CreateTeacherRequest',
    description: 'Body of `POST /api/teachers`. Unknown properties are ignored.',
    examples: [MARY],
  })
  component(teacherFields.name, { description: `Teacher's name. ${TEXT_RULES}` })
  component(teacherFields.subject, {
    description:
      'Subject taught: one of the listed subjects (exact, case-sensitive match). ' +
      'Surrounding whitespace is trimmed before validation.',
  })
  component(teacherFields.email, {
    description: `${EMAIL_RULES} Unique across teachers (case-insensitive); a duplicate returns 409.`,
  })
  component(teacherFields.contactNumber, {
    description:
      '8-digit Singapore number starting with 6, 8 or 9, without spaces or country code. ' +
      'Surrounding whitespace is trimmed before validation.',
  })

  const classFields = createClassBody.shape
  component(createClassBody, {
    id: 'CreateClassRequest',
    description: 'Body of `POST /api/classes`. Unknown properties are ignored.',
    examples: [{ level: 'Primary 1', name: 'Class 1A', teacherEmail: MARY.email }],
  })
  component(classFields.level, {
    description: 'Class level. Surrounding whitespace is trimmed before validation.',
  })
  component(classFields.name, {
    description: `Class name, unique within its level (a duplicate returns 409). ${TEXT_RULES}`,
  })
  component(classFields.teacherEmail, {
    description:
      `Email of an existing teacher, who becomes the form teacher. ${EMAIL_RULES} ` +
      'No such teacher returns 400; a teacher can be the form teacher of only one class (409).',
  })

  // Response shapes. Strict objects: responses contain exactly these properties.
  const teacher = component(
    z.strictObject({
      name: z.string(),
      subject: component(z.string(), {
        description:
          'Subject taught. New teachers always have one of the `CreateTeacherRequest` subjects; ' +
          'rows stored before that list was enforced may hold other text.',
      }),
      email: component(z.string(), { description: 'Lower-cased email address.' }),
      contactNumber: z.string().regex(SG_CONTACT_NUMBER),
    }),
    { id: 'Teacher', description: 'A registered teacher.', examples: [MARY] },
  )
  const schoolClass = component(
    z.strictObject({
      level: z.enum(CLASS_LEVELS),
      name: z.string(),
      formTeacher: z.strictObject({ name: z.string() }),
    }),
    { id: 'Class', description: 'A class and its form teacher.', examples: [CLASS_1A] },
  )
  component(z.strictObject({ data: z.array(teacher) }), {
    id: 'TeacherList',
    description:
      'Teachers, oldest first (unpaginated): all of them, or only those who are not yet a ' +
      'form teacher with `available=true`.',
    examples: [{ data: [MARY, KEN] }],
  })
  component(z.strictObject({ data: z.array(schoolClass) }), {
    id: 'ClassList',
    description: 'All classes, oldest first (unpaginated).',
    examples: [{ data: [CLASS_1A, CLASS_2B] }],
  })
  component(z.strictObject({ error: z.string() }), {
    id: 'Error',
    description: 'Every error response has this shape.',
    examples: [{ error: 'Malformed JSON body' }],
  })
  component(z.strictObject({ status: z.literal('ok') }), {
    id: 'LiveStatus',
    examples: [{ status: 'ok' }],
  })
  component(
    z.strictObject({
      status: z.enum(['ok', 'degraded']),
      db: component(z.boolean(), { description: 'PostgreSQL answered within 1 s.' }),
      redis: component(z.boolean(), { description: 'Redis answered within 1 s.' }),
    }),
    { id: 'ReadyStatus', examples: [{ status: 'ok', db: true, redis: true }] },
  )

  const { schemas } = z.toJSONSchema(registry, {
    metadata: registry, // read descriptions from the local registry, not the global one
    target: 'draft-2020-12', // the JSON Schema dialect of OpenAPI 3.1
    io: 'input', // request bodies are documented as clients send them
    unrepresentable: 'throw',
    uri: (id) => `#/components/schemas/${id}`,
    override: ({ zodSchema, jsonSchema }) => {
      if (!(zodSchema instanceof z.ZodPipe)) return
      const out = z.toJSONSchema(zodSchema.out, { io: 'output' }) as JsonObject
      const target = jsonSchema as JsonObject
      for (const key of PIPE_OUTPUT_KEYWORDS) {
        if (key in out && !(key in target)) target[key] = out[key]
      }
    },
  })
  const result: Record<string, JsonObject> = {}
  for (const [id, schema] of Object.entries(schemas)) {
    const { $schema: _dialect, $id: _id, ...rest } = schema as JsonObject
    result[id] = rest
  }
  return result
}

/** JSON Schema of one query parameter, as clients send it (from the route's Zod schema). */
function queryParamSchema(schema: z.ZodType): JsonObject {
  const { $schema: _dialect, ...rest } = z.toJSONSchema(schema, {
    target: 'draft-2020-12',
    io: 'input',
    unrepresentable: 'throw',
  }) as JsonObject
  return rest
}

/** `GET /api/teachers?available=…` (A12). */
export const AVAILABLE_ERROR = 'available: Must be true or false'

const schemaRef = (name: string) => ({ $ref: `#/components/schemas/${name}` })
const responseRef = (name: string) => ({ $ref: `#/components/responses/${name}` })

type Example = { summary: string; value: unknown }
type ErrorExamples = Record<string, [summary: string, error: string]>

function json(schema: unknown, examples?: Record<string, Example>) {
  return { 'application/json': examples ? { schema, examples } : { schema } }
}

function errorResponse(description: string, examples: ErrorExamples) {
  const out: Record<string, Example> = {}
  for (const [name, [summary, error]] of Object.entries(examples)) {
    out[name] = { summary, value: { error } }
  }
  return { description, content: json(schemaRef('Error'), out) }
}

/**
 * 400s every JSON-body endpoint produces before (or after) its own rules.
 * Keys match request-body example names where a request example exists.
 */
const BODY_ERRORS = {
  notAnObject: ['Body is a JSON array', 'Request body must be a JSON object'],
  bodyRequired: [
    'No body at all (no Content-Length or Transfer-Encoding; `Content-Length: 0` is parsed as `{}`)',
    'Request body is required',
  ],
  malformedJson: [
    'Body is not valid JSON, or a top-level primitive (only objects/arrays are parsed)',
    'Malformed JSON body',
  ],
  wrongContentType: [
    'Content-Type is missing or not application/json',
    'Content-Type must be application/json',
  ],
  invalidData: [
    'Database rejected a value (defence in depth; validation normally prevents this)',
    'Request contains invalid data',
  ],
} satisfies ErrorExamples

const VALIDATION_400 =
  'Invalid request. Body validation reports the first problem as `<field>: <message>`.'

const notModified = {
  description: 'Not Modified: `If-None-Match` matches the current strong `ETag`.',
}

/** The full OpenAPI 3.1 document as a plain JSON-serialisable object. */
export function buildOpenApiDocument() {
  const levels = CLASS_LEVELS.join(', ')
  const subjects = SUBJECTS.join(', ')
  const postErrors = {
    '413': responseRef('PayloadTooLarge'),
    '415': responseRef('UnsupportedMediaType'),
    '429': responseRef('TooManyRequests'),
    '500': responseRef('InternalServerError'),
  }
  const getErrors = {
    '429': responseRef('TooManyRequests'),
    '500': responseRef('InternalServerError'),
  }
  return {
    openapi: '3.1.0',
    info: {
      title: 'GSG School Admin API',
      version: pkg.version,
      description:
        'REST API for administrators to register teachers and create classes with a form ' +
        'teacher. Every error response is JSON `{ "error": "<message>" }`. POST bodies must be ' +
        '`application/json` (UTF-8) and at most 10 kB. `/api/*` is rate limited per client IP ' +
        '(429). Unknown routes return 404 `{ "error": "Route not found" }`.',
    },
    servers: [{ url: 'http://localhost:3000', description: 'Local development' }],
    tags: [
      { name: 'Teachers', description: 'Register and list teachers.' },
      { name: 'Classes', description: 'Create and list classes with a form teacher.' },
      { name: 'Health', description: 'Liveness and readiness probes (not rate limited).' },
    ],
    paths: {
      '/api/teachers': {
        post: {
          tags: ['Teachers'],
          operationId: 'createTeacher',
          summary: 'Register a teacher',
          requestBody: {
            required: true,
            content: json(schemaRef('CreateTeacherRequest'), {
              mary: { summary: 'Valid teacher', value: MARY },
              normalisedInput: {
                summary: 'Whitespace is trimmed and the email lower-cased',
                value: { ...KEN, name: '  Ken ', email: ' TeacherKen@Gmail.com ' },
              },
              duplicateEmail: {
                summary: 'Email already registered (compared case-insensitively)',
                value: { ...MARY, name: 'Mary Tan', email: 'TeacherMary@Gmail.com' },
              },
              invalidSubject: {
                summary: 'Subject is not one of the listed subjects',
                value: { ...MARY, subject: 'Maths' },
              },
              invalidEmail: { summary: 'Invalid email', value: { ...MARY, email: 'teachermary' } },
              invalidContactNumber: {
                summary: 'Contact number is not an 8-digit SG number',
                value: { ...MARY, contactNumber: '1234' },
              },
              missingField: {
                summary: 'Required field missing',
                value: { name: MARY.name, subject: MARY.subject, email: MARY.email },
              },
              blankName: { summary: 'Name is only whitespace', value: { ...MARY, name: '   ' } },
              tooLongName: {
                summary: 'Name longer than 100 characters',
                value: { ...MARY, name: 'M'.repeat(101) },
              },
              wrongType: { summary: 'Field is not a string', value: { ...MARY, name: 42 } },
              notAnObject: { summary: 'Body is a JSON array', value: [MARY] },
            }),
          },
          responses: {
            '201': {
              description: 'Teacher registered; the stored (normalised) teacher is returned.',
              content: json(schemaRef('Teacher'), {
                mary: { summary: 'Created', value: MARY },
                normalisedInput: { summary: 'Stored normalised', value: KEN },
              }),
            },
            '400': errorResponse(VALIDATION_400, {
              invalidSubject: ['Unknown subject', `subject: Must be one of ${subjects}`],
              invalidEmail: ['Invalid email', 'email: Invalid email address'],
              invalidContactNumber: [
                'Invalid contact number',
                'contactNumber: Must be an 8-digit Singapore number starting with 6, 8 or 9',
              ],
              missingField: ['Required field missing', 'contactNumber: Required'],
              blankName: ['Name is only whitespace', 'name: Must not be empty'],
              tooLongName: ['Name too long', 'name: Must be at most 100 characters'],
              wrongType: ['Field is not a string', 'name: Must be a string'],
              ...BODY_ERRORS,
            }),
            '409': errorResponse('A teacher with this email already exists.', {
              duplicateEmail: [
                'Email already registered',
                `A teacher with email ${MARY.email} already exists`,
              ],
            }),
            ...postErrors,
          },
        },
        get: {
          tags: ['Teachers'],
          operationId: 'listTeachers',
          summary: 'List teachers',
          description:
            'All teachers, or with `available=true` only those who are not yet the form ' +
            'teacher of a class (for choosing a form teacher). Other query parameters are ignored.',
          parameters: [
            {
              name: 'available',
              in: 'query',
              required: false,
              description:
                '`true`: only teachers who are not the form teacher of any class. `false` or ' +
                'omitted: all teachers. Exactly `true` or `false` (lower case, given once); ' +
                'anything else returns 400.',
              schema: queryParamSchema(listTeachersQuery.shape.available),
              example: 'true',
            },
          ],
          responses: {
            '200': {
              description:
                'Teachers, oldest first (unpaginated). Items have the same shape with or ' +
                'without `available`.',
              content: json(schemaRef('TeacherList'), {
                teachers: { summary: 'Two teachers', value: { data: [MARY, KEN] } },
                available: {
                  summary: '`?available=true` while Mary is the form teacher of Class 1A',
                  value: { data: [KEN] },
                },
                empty: { summary: 'No teachers yet', value: { data: [] } },
              }),
            },
            '304': notModified,
            '400': errorResponse('Invalid query parameter.', {
              invalidAvailable: ['`available` is not `true` or `false`', AVAILABLE_ERROR],
            }),
            ...getErrors,
          },
        },
      },
      '/api/classes': {
        post: {
          tags: ['Classes'],
          operationId: 'createClass',
          summary: 'Create a class with a form teacher',
          description: 'A teacher can be the form teacher of only one class.',
          requestBody: {
            required: true,
            content: json(schemaRef('CreateClassRequest'), {
              class1A: {
                summary: 'Valid class',
                value: { level: 'Primary 1', name: 'Class 1A', teacherEmail: MARY.email },
              },
              invalidLevel: {
                summary: 'Unknown level',
                value: { level: 'Primary 7', name: 'Class 7A', teacherEmail: MARY.email },
              },
              invalidEmail: {
                summary: 'Invalid teacher email',
                value: { level: 'Primary 1', name: 'Class 1A', teacherEmail: 'teachermary' },
              },
              missingField: {
                summary: 'Required field missing',
                value: { name: 'Class 1A', teacherEmail: MARY.email },
              },
              unknownTeacher: {
                summary: 'No teacher has this email',
                value: { level: 'Primary 1', name: 'Class 1A', teacherEmail: 'nobody@example.com' },
              },
              teacherAlreadyFormTeacher: {
                summary: 'Teacher already has a class (Mary is form teacher of Class 1A)',
                value: { level: 'Primary 2', name: 'Class 2B', teacherEmail: MARY.email },
              },
              duplicateClass: {
                summary: 'Class name already used in this level',
                value: { level: 'Primary 1', name: 'Class 1A', teacherEmail: KEN.email },
              },
              notAnObject: { summary: 'Body is a JSON array', value: [] },
            }),
          },
          responses: {
            '201': {
              description: 'Class created; returned in the list-item shape.',
              content: json(schemaRef('Class'), {
                class1A: { summary: 'Created', value: CLASS_1A },
              }),
            },
            '400': errorResponse(`${VALIDATION_400} Also returned when no teacher has the email.`, {
              invalidLevel: ['Unknown level', `level: Must be one of ${levels}`],
              invalidEmail: ['Invalid teacher email', 'teacherEmail: Invalid email address'],
              missingField: ['Required field missing', 'level: Required'],
              unknownTeacher: [
                'No teacher has this email',
                'No teacher with email nobody@example.com',
              ],
              ...BODY_ERRORS,
            }),
            '409': errorResponse(
              'The teacher is already a form teacher, or the class already exists in this level.',
              {
                teacherAlreadyFormTeacher: [
                  'Teacher already has a class',
                  `Teacher ${MARY.email} is already the form teacher of another class`,
                ],
                duplicateClass: [
                  'Class name already used in this level',
                  'Class Class 1A in Primary 1 already exists',
                ],
              },
            ),
            ...postErrors,
          },
        },
        get: {
          tags: ['Classes'],
          operationId: 'listClasses',
          summary: 'List classes',
          responses: {
            '200': {
              description: 'All classes with their form teacher, oldest first (unpaginated).',
              content: json(schemaRef('ClassList'), {
                classes: { summary: 'Two classes', value: { data: [CLASS_1A, CLASS_2B] } },
                empty: { summary: 'No classes yet', value: { data: [] } },
              }),
            },
            '304': notModified,
            ...getErrors,
          },
        },
      },
      '/health/live': {
        get: {
          tags: ['Health'],
          operationId: 'getLiveness',
          summary: 'Liveness probe',
          description: 'The process is up. Checks no dependencies and has no failure response.',
          responses: {
            '200': {
              description: 'Alive.',
              content: json(schemaRef('LiveStatus'), {
                ok: { summary: 'Alive', value: { status: 'ok' } },
              }),
            },
          },
        },
      },
      '/health/ready': {
        get: {
          tags: ['Health'],
          operationId: 'getReadiness',
          summary: 'Readiness probe',
          description: 'Pings PostgreSQL and Redis in parallel, each with a 1 s timeout.',
          responses: {
            '200': {
              description: 'PostgreSQL and Redis are reachable.',
              content: json(schemaRef('ReadyStatus'), {
                ready: { summary: 'Ready', value: { status: 'ok', db: true, redis: true } },
              }),
            },
            '503': {
              description: 'PostgreSQL or Redis is unreachable or did not answer within 1 s.',
              content: json(schemaRef('ReadyStatus'), {
                dbDown: {
                  summary: 'PostgreSQL unreachable',
                  value: { status: 'degraded', db: false, redis: true },
                },
              }),
            },
          },
        },
      },
    },
    components: {
      schemas: componentSchemas(),
      responses: {
        PayloadTooLarge: errorResponse('The body is larger than 10 kB.', {
          tooLarge: ['Body over 10 kB', 'Request body too large'],
        }),
        UnsupportedMediaType: errorResponse(
          'Unsupported charset or `Content-Encoding` (a wrong Content-Type is a 400).',
          {
            unsupportedCharset: ['Charset other than UTF-8', 'Unsupported charset'],
            unsupportedEncoding: ['Unknown Content-Encoding', 'Unsupported content encoding'],
          },
        ),
        TooManyRequests: {
          description:
            'Rate limit exceeded for this client IP. `RateLimit` and `RateLimit-Policy` ' +
            'headers (IETF draft 8) describe the limit and when it resets.',
          content: json(schemaRef('Error'), {
            rateLimited: { summary: 'Too many requests', value: { error: RATE_LIMIT_MESSAGE } },
          }),
        },
        InternalServerError: errorResponse(
          'Unexpected server error. Details are logged, never returned.',
          { internalError: ['Unexpected failure', 'Internal server error'] },
        ),
      },
    },
  }
}

export type OpenApiDocument = ReturnType<typeof buildOpenApiDocument>
