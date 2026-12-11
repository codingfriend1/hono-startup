import { defineStore } from 'pinia'
import { reactive, shallowRef } from 'vue'
import { useBetterAuthAdmin } from 'quasar-app-extension-better-auth-quasar'
import { ApiError, adminAction, api, request } from '../lib/api.js'
import { downloadJson, withSudo } from '../lib/sudo.js'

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
 * @property {'staff' | 'viewer' | 'support' | 'admin' | 'user'} [role]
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

  /**
   * Runs one change on many people, one at a time. Stops if the passkey check is cancelled.
   * Doesn't reload each person; reload the list afterwards.
   *
   * @param {string[]} ids
   * @param {'ban' | 'unban' | 'signOut' | 'remove'} kind
   * @param {{ reason?: string, days?: number }} [options] For bans.
   * @returns {Promise<{ done: string[], failed: { id: string, message: string }[] }>}
   */
  async function bulk(ids, kind, { reason, days } = {}) {
    /** @type {Record<typeof kind, (id: string) => Promise<any>>} */
    const actions = {
      ban: (id) =>
        admin.banUser(id, {
          ...(reason ? { reason } : {}),
          ...(days ? { expiresIn: days * 86_400 } : {}),
        }),
      unban: (id) => admin.unbanUser(id),
      signOut: (id) => admin.revokeUserSessions(id),
      remove: (id) => admin.removeUser(id),
    }
    /** @type {string[]} */
    const done = []
    /** @type {{ id: string, message: string }[]} */
    const failed = []
    for (const id of ids) {
      try {
        await adminAction(actions[kind](id))
        done.push(id)
        delete details[id] // changed or gone; loads again when opened
      } catch (problem) {
        if (problem instanceof ApiError && problem.code === 'CANCELLED') break
        failed.push({ id, message: /** @type {Error} */ (problem).message })
      }
    }
    return { done, failed }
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
    /** @param {string} id @param {string} role Such as `support`. */
    setRole: (id, role) => change(id, admin.setRole(id, role)),
    /** @param {string} id @param {boolean} enabled */
    setEmailSignIn: (id, enabled) => change(id, admin.setEmailSignIn(id, enabled)),
    /** @param {string} id */
    signOutEverywhere: (id) => change(id, admin.revokeUserSessions(id)),
    /**
     * Downloads everything stored about this person, for an access request.
     *
     * @param {string} id
     */
    async exportData(id) {
      const data = await withSudo(() =>
        request(() => api.api.admin.users[':id'].export.$get({ param: { id } })),
      )
      downloadJson(data, `user-${id}.json`)
    },
    /**
     * For someone who lost their passkey: removes their passkeys, signs them out, and turns
     * email codes on, so they can sign in with a code and add a new one.
     *
     * @param {string} id
     */
    async resetPasskeys(id) {
      await withSudo(() =>
        request(() => api.api.admin.users[':id']['reset-passkeys'].$post({ param: { id } })),
      )
      return load(id)
    },
    bulk,
    /** @param {string} id */
    async remove(id) {
      await adminAction(admin.removeUser(id))
      delete details[id]
      items.value = items.value.filter((item) => item.id !== id)
      total.value = Math.max(0, total.value - 1)
    },
  }
})
