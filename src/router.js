import { OpenAPIHono } from '@hono/zod-openapi'
import { validationHook } from './errors.js'

/**
 * @typedef {object} Variables
 * @property {string} requestId
 * @property {import('./logger.js').Logger} logger
 * @property {import('./db/client.js').Db} db
 * @property {import('./auth/auth.js').Auth} [auth]
 * @property {import('./auth/auth.js').User | null} user
 * @property {import('./auth/auth.js').Session | null} session
 */

/** @typedef {{ Bindings: Env, Variables: Variables }} AppEnv */

/** Creates a router with validation errors returned as Problem Details. Use one per feature. */
export const createRouter = () =>
  /** @type {OpenAPIHono<AppEnv, {}, '/'>} */ (new OpenAPIHono({ defaultHook: validationHook }))
