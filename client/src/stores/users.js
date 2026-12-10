import { defineStore } from 'pinia'
import { reactive, shallowRef } from 'vue'
import { useBetterAuthAdmin } from 'quasar-app-extension-better-auth-quasar'
import { adminAction, api, request } from '../lib/api.js'

/**
 * @typedef {object} UserSummary
 * @property {string} id
 * @property {string} name
 * @property {string} email
 * @property {boolean} emailVerified
 * @property {string} role
 * @property {boolean} banned
 * @property {string | null} banReason
 * @property {string | null} banExpires
 * @property {boolean} emailSignInEnabled
 * @property {number} passkeys
 * @property {string | null} lastActiveAt
 * @property {string} createdAt
 */

/**
 * @typedef {UserSummary & {
 *   signIns: { lastAt: string | null, last30Days: number, failedLast30Days: number },
 *   passkeyList: { id: string, name: string | null, deviceType: string, backedUp: boolean, createdAt: string | null }[],
 *   sessions: { id: string, signInMethod: string | null, ipAddress: string | null, userAgent: string | null, createdAt: string, lastActiveAt: string, expiresAt: string }[],
 * }} UserDetail
 */

/**
 * @typedef {object} UserQuery
 * @property {string} [q]
 * @property {'admin' | 'user'} [role]
 * @property {'active' | 'banned'} [status]
 * @property {'on' | 'off'} [emailSignIn]
 * @property {'createdAt' | 'email' | 'name'} [sort]
 * @property {'asc' | 'desc'} [order]
 * @property {number} [limit]
 * @property {number} [offset]
 */

/**
 * Users: the list the Users page shows, each user's details, and every change an admin can
 * make. Changes update what's on screen from the server's answer, so the list and the open
 * user always agree.
 */
export const useUsersStore = defineStore('users', () => {
  const admin = useBetterAuthAdmin()
  /** @type {import('vue').ShallowRef<UserSummary[]>} */
  const items = shallowRef([])
  const total = shallowRef(0)
  const loading = shallowRef(false)
  /** @type {Record<string, UserDetail>} */
  const details = reactive({})
  let latest = 0

  /** @param {UserQuery} query */
  async function list(query) {
    const ticket = ++latest
    loading.value = true
    try {
      const page = await request(() =>
        api.api.admin.users.$get({
          query: Object.fromEntries(
            Object.entries(query)
              .filter(([, value]) => value !== undefined && value !== '')
              .map(([key, value]) => [key, String(value)]),
          ),
        }),
      )
      // Only the newest request wins, so fast typing never shows an older result.
      if (ticket !== latest) return
      items.value = page.items
      total.value = page.total
    } finally {
      if (ticket === latest) loading.value = false
    }
  }

  /** @param {string} id */
  async function load(id) {
    const user = /** @type {UserDetail} */ (
      await request(() => api.api.admin.users[':id'].$get({ param: { id } }))
    )
    details[id] = user
    merge(user)
    return user
  }

  /** Puts a changed user into the list, wherever it shows. @param {Partial<UserSummary> & { id: string }} user */
  function merge(user) {
    items.value = items.value.map((item) => (item.id === user.id ? { ...item, ...user } : item))
    if (details[user.id]) Object.assign(details[user.id], user)
  }

  /**
   * Runs a change, then reloads the user so every field is the server's.
   *
   * @param {string} id
   * @param {Promise<any>} action An action of better-auth-quasar's admin store.
   */
  async function change(id, action) {
    await adminAction(action)
    return load(id)
  }

  return {
    items,
    total,
    loading,
    details,
    list,
    load,
    /** @param {string} id @param {{ reason?: string, days?: number }} options */
    ban: (id, { reason, days }) =>
      change(
        id,
        admin.banUser(id, {
          ...(reason ? { reason } : {}),
          ...(days ? { expiresIn: days * 86_400 } : {}),
        }),
      ),
    /** @param {string} id */
    unban: (id) => change(id, admin.unbanUser(id)),
    /** @param {string} id @param {'admin' | 'user'} role */
    setRole: (id, role) => change(id, admin.setRole(id, role)),
    /** @param {string} id @param {boolean} enabled */
    setEmailSignIn: (id, enabled) => change(id, admin.setEmailSignIn(id, enabled)),
    /** @param {string} id */
    signOutEverywhere: (id) => change(id, admin.revokeUserSessions(id)),
    /** @param {string} id */
    async remove(id) {
      await adminAction(admin.removeUser(id))
      delete details[id]
      items.value = items.value.filter((item) => item.id !== id)
      total.value = Math.max(0, total.value - 1)
    },
  }
})
