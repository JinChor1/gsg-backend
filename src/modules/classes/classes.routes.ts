import { Router } from 'express'
import type { AppDeps } from '../../app.js'
import { requireJson } from '../../middleware/require-json.js'
import { validateBody } from '../../middleware/validate.js'
import { createClassesRepository } from './classes.repository.js'
import { createClassBody, type CreateClassInput } from './classes.schema.js'
import { createClassesService } from './classes.service.js'

/** /api/classes — HTTP only; rules and caching live in the service. */
export function classesRouter({ db, cache }: Pick<AppDeps, 'db' | 'cache'>) {
  const service = createClassesService({ repo: createClassesRepository(db), cache })
  const router = Router()

  router.get('/', async (_req, res) => {
    res.type('application/json').send(await service.listJson())
  })

  router.post('/', requireJson, validateBody(createClassBody), async (req, res) => {
    res.status(201).json(await service.create(req.body as CreateClassInput))
  })

  return router
}
