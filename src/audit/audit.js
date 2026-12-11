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
import { serializeError } from '@codingfriend1/hono-kit'
import { isStaff } from '../admin/roles.js'
import { auditLog } from './audit-log.table.js'

/** @typedef {ReturnType<typeof import('@codingfriend1/hono-kit').createLogger>} Logger */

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
export async function audit(c, event) {
  await recordAudit(c.var.db, c.var.logger, event, {
    method: c.req.method,
    path: c.req.path,
    ip: c.req.header('cf-connecting-ip') ?? null,
    userAgent: c.req.header('user-agent') ?? null,
    requestId: c.var.requestId ?? null,
  })
}

/**
 * Records an event outside a request, such as from the daily cron job.
 *
 * @param {any} db Drizzle database.
 * @param {Logger | undefined} logger
 * @param {AuditEvent} event
 * @param {{ method: string, path: string, ip?: string | null, userAgent?: string | null, requestId?: string | null }} source
 *   Where it came from. Jobs use method `CRON`.
 */
export async function recordAudit(db, logger, { important, ...event }, source) {
  const email = event.details?.email
  const row = { ...event, ...source, email: typeof email === 'string' ? email.toLowerCase() : null }
  const level = important || event.outcome !== 'success' || event.impersonatorId ? 'warn' : 'info'
  logger?.[level]('audit', row)
  try {
    await db.insert(auditLog).values(row)
  } catch (error) {
    logger?.error('audit write failed', { ...row, ...serializeError(error) })
  }
}

/** Audit actions that are sign-in attempts. */
export const SIGN_IN_ACTIONS = [
  'auth /sign-in/email-otp',
  'auth /passkey/verify-authentication',
  'auth /magic-link/verify',
]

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
 * Whether a Better Auth endpoint failed, and its status. Redirects come back as errors with
 * a 3xx status: a magic link that signed someone in redirects too, so a redirect counts as
 * a success when it created a session, and as a failure (such as an expired link) otherwise.
 *
 * @param {{ path: string, context: any }} ctx Better Auth's hook context.
 */
export function authOutcome(ctx) {
  const returned = ctx.context.returned
  if (!isAPIError(returned)) return { failed: false, status: 200 }
  const status = returned.statusCode
  if (status >= 300 && status < 400) return { failed: !ctx.context.newSession, status }
  return { failed: true, status }
}

/**
 * Records a Better Auth endpoint's outcome. Run it from `hooks.after` in src/auth.js.
 *
 * @param {import('hono').Context} c
 * @param {{ path: string, body?: any, query?: any, context: any }} ctx Better Auth's hook context.
 */
export async function auditAuthEvent(c, ctx) {
  if (QUIET_AUTH_PATHS.has(ctx.path)) return
  const { failed, status } = authOutcome(ctx)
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
    const important = isStaff(user)
    if (!READS.has(c.req.method) || outcome === 'denied' || event.impersonatorId || important) {
      await audit(c, { ...event, outcome, important })
    } else {
      c.var.logger?.info('activity', { ...event, outcome })
    }
  })
