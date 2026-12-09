import { createMiddleware } from 'hono/factory'
import { problems } from '../errors.js'
import { createAuth } from './auth.js'

/** @typedef {import('hono').Context<import('../router.js').AppEnv>} AppContext */

/**
 * The Better Auth instance for this request, created on first use.
 *
 * @param {AppContext} c
 */
export function getAuth(c) {
  let auth = c.var.auth
  if (!auth) {
    auth = createAuth({ db: c.var.db, env: c.env })
    c.set('auth', auth)
  }
  return auth
}

/**
 * Loads the session, then rejects the request with a 401 problem if nobody is signed in.
 * Sets `c.var.user` and `c.var.session`.
 */
export const requireAuth = createMiddleware(
  /** @param {AppContext} c @param {import('hono').Next} next */
  async (c, next) => {
    const result = await getAuth(c).api.getSession({ headers: c.req.raw.headers })
    if (!result) throw problems.create('UNAUTHORIZED', { detail: 'Sign in to continue' })
    c.set('user', result.user)
    c.set('session', result.session)
    await next()
  },
)

/**
 * The signed-in user. Use only in routes behind `requireAuth`.
 *
 * @param {AppContext} c
 */
export function currentUser(c) {
  const { user } = c.var
  if (!user) throw problems.create('UNAUTHORIZED', { detail: 'Sign in to continue' })
  return user
}
