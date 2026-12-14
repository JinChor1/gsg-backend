import type { ErrorRequestHandler, RequestHandler } from 'express'
import { ZodError } from 'zod'
import { HttpError } from '../lib/http-error.js'

/** Every error leaves the API as `{ "error": "<message>" }` (assignment spec). */
export const notFoundHandler: RequestHandler = (_req, _res, next) => {
  next(HttpError.notFound('Route not found'))
}

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message })
    return
  }
  if (err instanceof ZodError) {
    const first = err.issues[0]
    const field = first?.path.join('.')
    res.status(400).json({ error: field ? `${field}: ${first?.message}` : 'Invalid request' })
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
    const message = err.type === 'entity.parse.failed' ? 'Malformed JSON body' : 'Invalid request'
    res.status(err.status).json({ error: message })
    return
  }
  req.log.error({ err }, 'unhandled error')
  // Never leak internals (stack, SQL) to clients.
  res.status(500).json({ error: 'Internal server error' })
}
