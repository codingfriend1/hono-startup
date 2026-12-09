import { createRoute, z } from '@hono/zod-openapi'
import { problemDetailsResponse } from 'hono-problem-details/openapi'
import { ping } from '../db/client.js'
import { problemDetails } from '../errors.js'
import { serializeError } from '../logger.js'
import { createRouter } from '../router.js'

const Status = z.object({ status: z.literal('ok') }).openapi('HealthStatus')

const live = createRoute({
  method: 'get',
  path: '/health',
  tags: ['Health'],
  summary: 'Liveness: the Worker is running',
  responses: {
    200: { description: 'Running', content: { 'application/json': { schema: Status } } },
  },
})

const ready = createRoute({
  method: 'get',
  path: '/ready',
  tags: ['Health'],
  summary: 'Readiness: the database answers',
  responses: {
    200: { description: 'Ready', content: { 'application/json': { schema: Status } } },
    503: problemDetailsResponse(503),
  },
})

export const healthRoutes = createRouter()
  .openapi(live, (c) => c.json({ status: /** @type {const} */ ('ok') }, 200))
  .openapi(ready, async (c) => {
    try {
      await ping(c.var.db)
    } catch (error) {
      c.var.logger.error('database unreachable', serializeError(error))
      throw problemDetails({ status: 503, detail: 'Database unreachable' })
    }
    return c.json({ status: /** @type {const} */ ('ok') }, 200)
  })
