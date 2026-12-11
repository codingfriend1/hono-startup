/**
 * Staff roles, as the server defines them in src/admin/roles.js. The server checks every
 * permission; the panel only uses these to label people and hide what a role can't do.
 */

/** Roles that can open the panel, least privilege first. */
export const STAFF_ROLES = /** @type {const} */ (['viewer', 'support', 'admin'])

/** @typedef {typeof STAFF_ROLES[number]} StaffRole */

/** What each role is for, in words. */
export const ROLES = /** @type {const} */ ([
  { value: 'user', label: 'User', description: 'No admin panel access' },
  { value: 'viewer', label: 'Viewer', description: 'Looks people up and reads the audit log' },
  {
    value: 'support',
    label: 'Support',
    description: 'Also bans, signs people out, turns email codes on or off, exports data',
  },
  {
    value: 'admin',
    label: 'Admin',
    description: 'Everything, including roles, deleting accounts, and access reviews',
  },
])

/**
 * The highest staff role in a role value such as `user,support`, or null.
 *
 * @param {string | null | undefined} role
 * @returns {StaffRole | null}
 */
export function staffRole(role) {
  const names = (role ?? '').split(',').map((name) => name.trim())
  return [...STAFF_ROLES].reverse().find((name) => names.includes(name)) ?? null
}

/** @param {string | null | undefined} role */
export const roleLabel = (role) =>
  ROLES.find((option) => option.value === (staffRole(role) ?? 'user'))?.label ?? 'User'
