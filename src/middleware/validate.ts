import type { RequestHandler } from 'express'
import type { z } from 'zod'

/** Parse req.body with a Zod schema; on failure the ZodError goes to the error handler. */
export function validateBody<S extends z.ZodType>(schema: S): RequestHandler {
  return (req, _res, next) => {
    req.body = schema.parse(req.body)
    next()
  }
}

/**
 * Parse req.query with a Zod schema into `res.locals.query` (Express 5's
 * `req.query` is a read-only getter). On failure the ZodError goes to the
 * error handler, so the client gets 400 `{ "error": "<param>: <message>" }`.
 */
export function validateQuery<S extends z.ZodType>(schema: S): RequestHandler {
  return (req, res, next) => {
    res.locals.query = schema.parse(req.query)
    next()
  }
}
