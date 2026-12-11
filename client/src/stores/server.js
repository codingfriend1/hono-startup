import { defineStore } from 'pinia'
import { shallowRef } from 'vue'
import { api, request } from '../lib/api.js'

/**
 * @typedef {object} ServerInfo
 * @property {string} appName
 * @property {string} environment
 * @property {number} sudoMinutes
 * @property {string} role The signed-in staff member's role.
 * @property {Record<string, boolean>} can What their role allows, such as `ban` or `delete`.
 */

/**
 * The app this panel manages: its name, environment, how long sudo mode lasts, and what the
 * signed-in staff member's role allows.
 */
export const useServerStore = defineStore('server', () => {
  /** @type {import('vue').ShallowRef<ServerInfo | null>} */
  const info = shallowRef(null)

  async function load() {
    info.value ??= await request(() => api.api.admin.info.$get())
    return info.value
  }

  /**
   * Whether the signed-in role allows this. False until the info loads; the server checks
   * again either way.
   *
   * @param {'ban' | 'update' | 'revokeSessions' | 'delete' | 'setRole' | 'exportData' | 'reviewAccess'} ability
   */
  const can = (ability) => info.value?.can[ability] === true

  return { info, load, can }
})
