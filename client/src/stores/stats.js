import { defineStore } from 'pinia'
import { shallowRef } from 'vue'
import { api, request } from '../lib/api.js'

/** Counts for the overview. Kept between visits, and refreshed each time it opens. */
export const useStatsStore = defineStore('stats', () => {
  /** @type {import('vue').ShallowRef<Awaited<ReturnType<typeof fetchStats>> | null>} */
  const stats = shallowRef(null)
  const fetchStats = () => request(() => api.api.admin.stats.$get())

  async function load() {
    stats.value = await fetchStats()
  }

  return { stats, load }
})
