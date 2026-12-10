/**
 * The audit trail for the Safeguards Rule's activity logging (16 CFR 314.4(c)(8)).
 *
 * - Every auth action (sign-ins and their failures, sign-out, email changes, account
 *   deletion, and every admin action) is recorded by `auditAuthEvent`, which src/auth.js
 *   runs after each Better Auth endpoint.
 * - Every other request by a signed-in user is checked by `auditTrail()`. Changes, admin
 *   requests, impersonated requests, and denied requests are recorded. Reads of a user's own
 *   data go to Workers Logs only, so they don't cost a database write each.
 *
 * Each record is saved in the `audit_log` table and also written to Workers Logs as an
 * `audit` line. Problems are written at the `warn` level, so alerts can watch for them.
 */
import { isAPIError } from 'better-auth/api'
import { createMiddleware } from 'hono/factory'
import { hasRole, serializeError } from '@codingfriend1/hono-kit'
import { auditLog } from './audit-log.table.js'

/**
 * @typedef {object} AuditEvent
 * @property {string} action
 * @property {'success' | 'failure' | 'denied'} outcome
 * @property {number} [status]
 * @property {string | null} [actorId]
 * @property {string | null} [impersonatorId]
 * @property {string | null} [targetId]
 * @property {Record<string, unknown> | null} [details]
 * @property {boolean} [important] Log at `warn` even when it succeeded.
 */

/**
 * Records one event in the audit log and in Workers Logs. A failed write is logged as an
 * error and doesn't fail the request.
 *
 * @param {import('hono').Context} c
 * @param {AuditEvent} event
 */
export async function audit(c, { important, ...event }) {
  const row = {
    ...event,
    method: c.req.method,
    path: c.req.path,
    ip: c.req.header('cf-connecting-ip') ?? null,
    userAgent: c.req.header('user-agent') ?? null,
    requestId: c.var.requestId ?? null,
  }
  const level = important || event.outcome !== 'success' || event.impersonatorId ? 'warn' : 'info'
  c.var.logger?.[level]('audit', row)
  try {
    await c.var.db.insert(auditLog).values(row)
  } catch (error) {
    c.var.logger?.error('audit write failed', { ...row, ...serializeError(error) })
  }
}

/** Auth endpoints that only read state or fetch options. They run on nearly every request. */
const QUIET_AUTH_PATHS = new Set([
  '/get-session',
  '/ok',
  '/error',
  '/open-api/generate-schema',
  '/passkey/generate-authenticate-options',
  '/passkey/generate-register-options',
])

/** Request fields that are safe to keep. Codes, tokens, and passkey responses never are. */
const SAFE_FIELDS = ['email', 'newEmail', 'type', 'role', 'banReason', 'banExpiresIn']

/** @param {unknown} body */
function safeDetails(body) {
  if (!body || typeof body !== 'object') return null
  const fields = /** @type {Record<string, any>} */ (body)
  /** @type {Record<string, unknown>} */
  const details = {}
  for (const key of SAFE_FIELDS) if (key in fields) details[key] = fields[key]
  // Updates: which fields changed, and the sign-in setting, which recovery depends on.
  const data = fields.data && typeof fields.data === 'object' ? fields.data : undefined
  if (data) details.changed = Object.keys(data)
  for (const source of [fields, data ?? {}]) {
    if ('emailSignInEnabled' in source) details.emailSignInEnabled = source.emailSignInEnabled
  }
  return Object.keys(details).length ? details : null
}

/**
 * Records a Better Auth endpoint's outcome. Run it from `hooks.after` in src/auth.js.
 *
 * @param {import('hono').Context} c
 * @param {{ path: string, body?: any, query?: any, context: any }} ctx Better Auth's hook context.
 */
export async function auditAuthEvent(c, ctx) {
  if (QUIET_AUTH_PATHS.has(ctx.path)) return
  const returned = ctx.context.returned
  const failed = isAPIError(returned)
  const status = failed ? returned.statusCode : 200
  /** @type {{ user: { id: string }, session: { impersonatedBy?: string | null } } | null} */
  const session = ctx.context.newSession ?? ctx.context.session ?? null
  await audit(c, {
    action: `auth ${ctx.path}`,
    outcome: failed ? (status === 401 || status === 403 ? 'denied' : 'failure') : 'success',
    status,
    actorId: session?.user.id ?? null,
    impersonatorId: session?.session.impersonatedBy ?? null,
    targetId: ctx.body?.userId ?? ctx.query?.userId ?? ctx.query?.id ?? null,
    details: safeDetails(ctx.body),
    important: ctx.path.startsWith('/admin/') || ctx.path.startsWith('/delete-user'),
  })
}

const READS = new Set(['GET', 'HEAD', 'OPTIONS'])

/**
 * Middleware: records the app's own routes (everything outside Better Auth). Use after
 * `auth()`. It sees the user that `requireAuth()` or `crud()` loaded for the route.
 */
export const auditTrail = () =>
  createMiddleware(async (c, next) => {
    await next()
    if (c.req.path.startsWith('/api/auth/')) return // recorded by auditAuthEvent
    const { user, session } = c.var
    const status = c.res.status
    const event = {
      action: `${c.req.method} ${c.req.path}`,
      status,
      actorId: user?.id ?? null,
      impersonatorId:
        /** @type {{ impersonatedBy?: string | null } | null} */ (session)?.impersonatedBy ?? null,
    }
    if (status === 401) {
      // Signed out, so there's no one to attribute it to. Logs only, to keep anonymous
      // traffic from filling the table.
      c.var.logger?.warn('audit', { ...event, outcome: 'denied', path: c.req.path })
      return
    }
    if (!user) return // a public route
    const outcome = status === 403 ? 'denied' : status >= 400 ? 'failure' : 'success'
    const important = hasRole(user, 'admin')
    if (!READS.has(c.req.method) || outcome === 'denied' || event.impersonatorId || important) {
      await audit(c, { ...event, outcome, important })
    } else {
      c.var.logger?.info('activity', { ...event, outcome })
    }
  })
