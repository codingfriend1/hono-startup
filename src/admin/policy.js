/**
 * Rules for staff sessions (see roles.js), enforced on the server for both Better Auth's `/admin/*`
 * endpoints (see `hooks.before` in src/auth.js) and this app's `/api/admin/*` routes.
 *
 * - **Passkey required.** Admin requests only work from a session that signed in with a
 *   passkey. An admin who signed in with an email code may add their first passkey, then
 *   signs in with it. This is the multi-factor step for admin access: the passkey is
 *   something they have, unlocked by something they are or know.
 * - **Sudo mode.** Changes (ban, role, delete, settings, sign-outs) also need a sign-in
 *   within the last `SUDO_MINUTES`. Otherwise the request fails with `session-not-fresh`,
 *   and the panel asks for the passkey again, then retries.
 */
import { createMiddleware } from 'hono/factory'
import { problems, requireAuth } from '@codingfriend1/hono-kit'
import { STAFF_ROLES, can, isStaff } from './roles.js'
import { MINUTE } from '../time.js'

/** How long after signing in an admin may make changes without signing in again. */
export const SUDO_MINUTES = 15

/** The sign-in method recorded on each session, by the Better Auth path that created it. */
export const SIGN_IN_METHODS = /** @type {const} */ ({
  '/passkey/verify-authentication': 'passkey',
  '/sign-in/email-otp': 'email-otp',
  '/magic-link/verify': 'magic-link',
})

/** Better Auth admin endpoints that only read. Every other `/admin/*` endpoint changes something. */
const ADMIN_READS = new Set([
  '/admin/list-users',
  '/admin/get-user',
  '/admin/list-user-sessions',
  '/admin/has-permission',
])

/** @param {string} path A Better Auth endpoint path, such as `/admin/ban-user`. */
export const needsSudo = (path) => path.startsWith('/admin/') && !ADMIN_READS.has(path)

/**
 * @typedef {object} PolicyProblem
 * @property {string} code `admin-passkey-required` or `session-not-fresh`.
 * @property {string} message
 */

/**
 * Why this session may not make an admin request, or null when it may.
 *
 * @param {{ signInMethod?: string | null, createdAt: Date | string | number }} session
 * @param {{ sudo?: boolean, now?: number }} [options]
 * @returns {PolicyProblem | null}
 */
export function adminSessionProblem(session, { sudo = false, now = Date.now() } = {}) {
  if (session.signInMethod !== 'passkey') {
    return { code: 'admin-passkey-required', message: 'Admin access needs a passkey sign-in' }
  }
  const age = now - new Date(session.createdAt).getTime()
  if (sudo && age > SUDO_MINUTES * MINUTE) {
    return { code: 'session-not-fresh', message: 'Confirm with your passkey to continue' }
  }
  return null
}

/**
 * Whether this session may add or remove passkeys. Staff passkeys guard admin access,
 * so once staff have one, changing them needs a recent passkey sign-in. Their first
 * passkey can be added from an email-code sign-in.
 *
 * @param {Record<string, any>} user
 * @param {{ signInMethod?: string | null, createdAt: Date | string | number }} session
 * @param {number} passkeys How many passkeys the user has now.
 * @returns {PolicyProblem | null}
 */
export function passkeyChangeProblem(user, session, passkeys) {
  if (!isStaff(user) || passkeys === 0) return null
  return adminSessionProblem(session, { sudo: true })
}

/**
 * Why this staff member may not change this account, or null when they may. Only admins
 * act on other staff, so support can't ban an admin or turn their email sign-in back on.
 *
 * @param {{ role?: string | null }} actor
 * @param {{ role?: string | null } | null | undefined} target
 * @returns {PolicyProblem | null}
 */
export function staffTargetProblem(actor, target) {
  if (!target || !isStaff(target) || can(actor, { user: ['set-role'] })) return null
  return { code: 'staff-target', message: 'Only admins can change staff accounts' }
}

/**
 * Middleware for this app's admin routes: staff signed in with a passkey, whose role allows
 * `permissions`. With `sudo`, the sign-in must also be recent.
 *
 * @example middleware: requireStaff({ user: ['list'] })
 *
 * @param {import('./roles.js').Permissions} permissions
 * @param {{ sudo?: boolean }} [options]
 */
export const requireStaff = (permissions, { sudo = false } = {}) => [
  requireAuth(...STAFF_ROLES),
  createMiddleware(async (c, next) => {
    const problem = adminSessionProblem(/** @type {any} */ (c.var.session), { sudo })
    if (problem) {
      throw problems.create('FORBIDDEN', {
        detail: problem.message,
        extensions: { code: problem.code },
      })
    }
    if (!can(/** @type {any} */ (c.var.user), permissions)) {
      throw problems.create('FORBIDDEN', {
        detail: 'Your role does not allow this',
        extensions: { code: 'role-not-allowed' },
      })
    }
    await next()
  }),
]
