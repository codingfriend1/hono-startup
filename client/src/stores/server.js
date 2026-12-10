import { defineStore } from 'pinia'
import { shallowRef } from 'vue'
import { api, request } from '../lib/api.js'

/** The app this panel manages: its name, environment, and how long sudo mode lasts. */
export const useServerStore = defineStore('server', () => {
  /** @type {import('vue').ShallowRef<{ appName: string, environment: string, sudoMinutes: number } | null>} */
  const info = shallowRef(null)

  async function load() {
    info.value ??= await request(() => api.api.admin.info.$get())
    return info.value
  }

  return { info, load }
})
