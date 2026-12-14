import { Router } from 'express'
import type { AppDeps } from '../../app.js'
import { requireJson } from '../../middleware/require-json.js'
import { validateBody } from '../../middleware/validate.js'
import { createTeachersRepository } from './teachers.repository.js'
import { createTeacherBody, type CreateTeacherInput } from './teachers.schema.js'
import { createTeachersService } from './teachers.service.js'

/** /api/teachers — HTTP only; rules and caching live in the service. */
export function teachersRouter({ db, cache }: Pick<AppDeps, 'db' | 'cache'>) {
  const service = createTeachersService({ repo: createTeachersRepository(db), cache })
  const router = Router()

  router.get('/', async (_req, res) => {
    res.type('application/json').send(await service.listJson())
  })

  router.post('/', requireJson, validateBody(createTeacherBody), async (req, res) => {
    res.status(201).json(await service.create(req.body as CreateTeacherInput))
  })

  return router
}
