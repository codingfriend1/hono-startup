/**
 * Staff roles, least privilege first. Each person gets the smallest role their work needs:
 *
 * - **viewer** looks people up and reads the audit log, but changes nothing.
 * - **support** also bans and unbans, signs people out, turns email sign-in on or off (account
 *   recovery), and exports a person's data. Support can't act on other staff.
 * - **admin** can do everything: change roles, delete accounts, and complete access reviews.
 *
 * Better Auth's admin plugin checks these for its `/admin/*` endpoints, and `requireStaff()`
 * in policy.js checks them for this app's `/api/admin/*` routes. No role can impersonate
 * people or set passwords: this app has no passwords, and an admin acting as a user can't be
 * told apart from that user in the audit log.
 */
import { createAccessControl } from 'better-auth/plugins/access'
import { defaultStatements } from 'better-auth/plugins/admin/access'
import { or, sql } from 'drizzle-orm'
import { hasRole } from '@codingfriend1/hono-kit'
import { user } from '../db.js'

/** Better Auth's permissions, plus this app's own. */
export const statements = /** @type {const} */ ({
  ...defaultStatements,
  // Read the audit log, health, and access review.
  audit: ['read'],
  // Download everything stored about one person.
  data: ['export'],
  // Record that staff access was reviewed.
  access: ['review'],
})

export const ac = createAccessControl(statements)

export const roles = {
  viewer: ac.newRole({
    user: ['list', 'get'],
    session: ['list'],
    audit: ['read'],
  }),
  support: ac.newRole({
    user: ['list', 'get', 'ban', 'update'],
    session: ['list', 'revoke'],
    audit: ['read'],
    data: ['export'],
  }),
  admin: ac.newRole({
    user: ['create', 'list', 'get', 'update', 'ban', 'delete', 'set-role', 'set-email'],
    session: ['list', 'revoke', 'delete'],
    audit: ['read'],
    data: ['export'],
    access: ['review'],
  }),
  user: ac.newRole({ user: [], session: [] }),
}

/** Roles that can open the admin panel, least privilege first. */
export const STAFF_ROLES = /** @type {const} */ (['viewer', 'support', 'admin'])

/** @typedef {typeof STAFF_ROLES[number]} StaffRole */
/** @typedef {{ [K in keyof typeof statements]?: (typeof statements)[K][number][] }} Permissions */

/** @param {{ role?: string | null }} user */
export const isStaff = (user) => hasRole(user, ...STAFF_ROLES)

/**
 * Whether any of the user's roles allows all of these permissions.
 *
 * @param {{ role?: string | null }} user
 * @param {Permissions} permissions Such as `{ user: ['ban'] }`.
 */
export function can(user, permissions) {
  return (user.role ?? 'user').split(',').some((name) => {
    const role = roles[/** @type {keyof typeof roles} */ (name.trim())]
    return role ? role.authorize(/** @type {any} */ (permissions)).success : false
  })
}

/**
 * Whether a role value names a staff role, such as `support` or `user,admin`.
 *
 * @param {unknown} role A string or an array of strings, as Better Auth accepts.
 */
export const grantsStaff = (role) =>
  (Array.isArray(role) ? role : String(role ?? '').split(',')).some((name) =>
    STAFF_ROLES.includes(/** @type {StaffRole} */ (String(name).trim())),
  )

/**
 * SQL: the user has any of these roles. Better Auth stores several roles comma-separated,
 * like `user,admin`.
 *
 * @param {readonly string[]} names
 */
export const withRole = (names) =>
  or(
    ...names.map(
      (name) => sql`(',' || replace(${user.role}, ' ', '') || ',') like ${`%,${name},%`}`,
    ),
  )
