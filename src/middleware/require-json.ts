import type { RequestHandler } from 'express'
import { HttpError } from '../lib/http-error.js'

/**
 * Rejects requests whose Content-Type is not application/json (parameters
 * such as `; charset=utf-8` are allowed). Apply to routes that take a JSON body.
 */
export const requireJson: RequestHandler = (req, _res, next) => {
  const mediaType = req.headers['content-type']?.split(';')[0]?.trim().toLowerCase()
  if (mediaType !== 'application/json') {
    next(HttpError.badRequest('Content-Type must be application/json'))
    return
  }
  next()
}
