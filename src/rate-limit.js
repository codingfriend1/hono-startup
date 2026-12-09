import { createMiddleware } from 'hono/factory'
import { problems } from './errors.js'

/**
 * Edge rate limiting with the Workers Rate Limiting binding (see `ratelimits` in wrangler.jsonc).
 * Counts per signed-in user, or per IP address when signed out. Skipped when the binding is absent.
 *
 * @type {import('hono').MiddlewareHandler<import('./router.js').AppEnv>}
 */
export const rateLimit = createMiddleware(async (c, next) => {
  const limiter = c.env.RATE_LIMITER
  if (limiter) {
    const key = c.var.user?.id ?? c.req.header('cf-connecting-ip') ?? 'anonymous'
    const { success } = await limiter.limit({ key })
    if (!success)
      throw problems.create('RATE_LIMITED', { detail: 'Too many requests. Try again in a minute.' })
  }
  await next()
})
