import { z } from 'zod'

/** Env is validated once at startup: the process refuses to boot on bad config. */
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: z.url(),
  DB_POOL_MAX: z.coerce.number().int().positive().default(10),
  REDIS_URL: z.url(),
  CACHE_TTL_SECONDS: z.coerce.number().int().nonnegative().default(60),
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:5173')
    .transform((s) =>
      s
        .split(',')
        .map((o) => o.trim())
        .filter(Boolean),
    ),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(300),
  TRUST_PROXY: z.coerce.number().int().nonnegative().default(0),
})

export type Env = z.infer<typeof envSchema>

function parseOrThrow<S extends z.ZodType>(schema: S, source: NodeJS.ProcessEnv): z.output<S> {
  const parsed = schema.safeParse(source)
  if (!parsed.success) {
    throw new Error(`Invalid environment configuration:\n${z.prettifyError(parsed.error)}`)
  }
  return parsed.data
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  return parseOrThrow(envSchema, source)
}

/** Subset for DB-only tools (migrations): same rules, but no Redis/HTTP settings required. */
const dbEnvSchema = envSchema.pick({ NODE_ENV: true, LOG_LEVEL: true, DATABASE_URL: true })
export type DbEnv = z.infer<typeof dbEnvSchema>

export function loadDbEnv(source: NodeJS.ProcessEnv = process.env): DbEnv {
  return parseOrThrow(dbEnvSchema, source)
}
