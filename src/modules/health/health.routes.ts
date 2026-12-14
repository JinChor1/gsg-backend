import { sql } from 'drizzle-orm'
import { Router } from 'express'
import type { AppDeps } from '../../app.js'

const CHECK_TIMEOUT_MS = 1_000

/** Resolves true/false within CHECK_TIMEOUT_MS so a hung dependency can't hang the probe. */
function check(probe: () => Promise<unknown>): Promise<boolean> {
  return Promise.race([
    probe().then(
      () => true,
      () => false,
    ),
    new Promise<boolean>((resolve) => setTimeout(resolve, CHECK_TIMEOUT_MS, false).unref()),
  ])
}

/** Liveness (process up) and readiness (dependencies reachable) probes for hosting/CI. */
export function healthRouter({ db, redis }: Pick<AppDeps, 'db' | 'redis'>) {
  const router = Router()

  router.get('/live', (_req, res) => {
    res.json({ status: 'ok' })
  })

  router.get('/ready', async (_req, res) => {
    const [dbOk, redisOk] = await Promise.all([
      check(() => db.execute(sql`select 1`)),
      check(() => redis.ping()),
    ])
    const ok = dbOk && redisOk
    res.status(ok ? 200 : 503).json({ status: ok ? 'ok' : 'degraded', db: dbOk, redis: redisOk })
  })

  return router
}
