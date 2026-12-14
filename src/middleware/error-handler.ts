import type { ErrorRequestHandler, RequestHandler } from 'express'
import { ZodError } from 'zod'
import { HttpError } from '../lib/http-error.js'
import { pgErrorCode } from '../lib/pg-errors.js'

/** Every error leaves the API as `{ "error": "<message>" }` (assignment spec). */
export const notFoundHandler: RequestHandler = (_req, _res, next) => {
  next(HttpError.notFound('Route not found'))
}

/** express.json() error types → client-facing messages. */
const BODY_PARSER_MESSAGES: Record<string, string> = {
  'entity.parse.failed': 'Malformed JSON body',
  'entity.too.large': 'Request body too large',
  'charset.unsupported': 'Unsupported charset',
  'encoding.unsupported': 'Unsupported content encoding',
}

/**
 * Drizzle wraps driver errors in DrizzleQueryError, whose message and `params`
 * contain the bound values (emails, phone numbers). Log only the driver error
 * and the parameterised SQL text, never the values.
 */
export function toLoggableError(err: unknown): unknown {
  if (
    err instanceof Error &&
    'query' in err &&
    'params' in err &&
    typeof err.query === 'string' &&
    err.cause instanceof Error
  ) {
    const cause = err.cause as Error & { code?: unknown; constraint?: unknown }
    return {
      // DrizzleQueryError doesn't set `name`, so use the class name.
      type: err.constructor.name,
      query: err.query,
      cause: {
        type: cause.name,
        message: cause.message,
        code: cause.code,
        constraint: cause.constraint,
        stack: cause.stack,
      },
    }
  }
  return err
}

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message })
    return
  }
  if (err instanceof ZodError) {
    const first = err.issues[0]
    const field = first?.path.join('.')
    // Field issues read "<field>: <message>"; root issues (e.g. missing body) use the message as-is.
    const message = field ? `${field}: ${first?.message}` : (first?.message ?? 'Invalid request')
    res.status(400).json({ error: message })
    return
  }
  // express.json() parse failures and oversized bodies carry a 4xx status.
  if (
    typeof err === 'object' &&
    err !== null &&
    'status' in err &&
    typeof err.status === 'number' &&
    err.status < 500
  ) {
    const type = 'type' in err && typeof err.type === 'string' ? err.type : ''
    res.status(err.status).json({ error: BODY_PARSER_MESSAGES[type] ?? 'Invalid request' })
    return
  }
  // Postgres class 22 "data exception" (bad encoding, value too long…): input the
  // validation layer should have caught. It's still the client's input, so 400.
  if (pgErrorCode(err)?.startsWith('22')) {
    req.log.warn({ err: toLoggableError(err) }, 'database rejected input')
    res.status(400).json({ error: 'Request contains invalid data' })
    return
  }
  req.log.error({ err: toLoggableError(err) }, 'unhandled error')
  // Never leak internals (stack, SQL) to clients.
  res.status(500).json({ error: 'Internal server error' })
}
