import { Hono } from 'hono'
import { problemDetails } from '../errors.js'
import { getAuth } from './auth.middleware.js'

/**
 * Hands /auth/* to Better Auth, and converts its error bodies to Problem Details
 * so every error from this API has the same shape.
 */
export const authRoutes = /** @type {Hono<import('../router.js').AppEnv, {}, '/'>} */ (
  new Hono()
).on(['GET', 'POST'], '/*', async (c) => {
  const response = await getAuth(c).handler(c.req.raw)
  if (response.ok || !response.headers.get('content-type')?.includes('application/json')) {
    return response
  }
  /** @type {{ code?: string, message?: string }} */
  const body = await response.json().catch(() => ({}))
  const retryAfter = response.headers.get('x-retry-after')
  throw problemDetails({
    status: response.status,
    detail: body.message,
    extensions: { code: body.code, ...(retryAfter && { retryAfter: Number(retryAfter) }) },
  })
})
