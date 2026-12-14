import type { RequestHandler } from 'express'
import type { z } from 'zod'

/** Parse req.body with a Zod schema; on failure the ZodError goes to the error handler. */
export function validateBody<S extends z.ZodType>(schema: S): RequestHandler {
  return (req, _res, next) => {
    req.body = schema.parse(req.body)
    next()
  }
}
