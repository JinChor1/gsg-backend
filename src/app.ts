import compression from 'compression'
import cors from 'cors'
import express from 'express'
import { rateLimit } from 'express-rate-limit'
import helmet from 'helmet'
import type { Redis } from 'ioredis'
import type { Logger } from 'pino'
import { pinoHttp } from 'pino-http'
import { RedisStore } from 'rate-limit-redis'
import type { Env } from './config/env.js'
import type { Database } from './db/client.js'
import type { Cache } from './lib/cache.js'
import { errorHandler, notFoundHandler } from './middleware/error-handler.js'
import { classesRouter } from './modules/classes/classes.routes.js'
import { healthRouter } from './modules/health/health.routes.js'
import { teachersRouter } from './modules/teachers/teachers.routes.js'

/** Body of a 429 from the `/api` rate limiter (documented in the OpenAPI file). */
export const RATE_LIMIT_MESSAGE = 'Too many requests, please try again later'

export type AppDeps = {
  env: Env
  logger: Logger
  db: Database
  redis: Redis
  cache: Cache
}

/**
 * Builds the Express app from injected dependencies (no globals), so tests
 * can pass fakes and exercise the full HTTP stack with supertest.
 */
export function createApp(deps: AppDeps) {
  const { env, logger, redis } = deps
  const app = express()

  app.disable('x-powered-by')
  app.set('trust proxy', env.TRUST_PROXY)
  app.set('etag', 'strong')

  app.use(pinoHttp({ logger, autoLogging: env.NODE_ENV !== 'test' }))
  app.use(helmet())
  app.use(cors({ origin: env.CORS_ORIGINS }))
  app.use(compression())
  app.use(express.json({ limit: '10kb' }))

  app.use('/health', healthRouter(deps))

  const api = express.Router()
  if (env.NODE_ENV !== 'test') {
    api.use(
      rateLimit({
        windowMs: env.RATE_LIMIT_WINDOW_MS,
        limit: env.RATE_LIMIT_MAX,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        // Fail open: a Redis outage must not take the API down.
        passOnStoreError: true,
        message: { error: RATE_LIMIT_MESSAGE },
        // Shared counter across instances; survives restarts.
        store: new RedisStore({
          prefix: 'rl:',
          sendCommand: (command: string, ...args: string[]) =>
            redis.call(command, ...args) as Promise<number>,
        }),
      }),
    )
  }
  // Feature routers mount here.
  api.use('/teachers', teachersRouter(deps))
  api.use('/classes', classesRouter(deps))
  app.use('/api', api)

  app.use(notFoundHandler)
  app.use(errorHandler)

  return app
}
