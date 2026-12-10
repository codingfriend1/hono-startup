import { defineStore } from 'pinia'
import { shallowRef } from 'vue'
import { api, request } from '../lib/api.js'

/**
 * @typedef {object} AuditEntry
 * @property {string} id
 * @property {string} action
 * @property {'success' | 'failure' | 'denied'} outcome
 * @property {number | null} status
 * @property {string | null} actorId
 * @property {string | null} actorEmail
 * @property {string | null} targetId
 * @property {string | null} targetEmail
 * @property {string} method
 * @property {string} path
 * @property {string | null} ip
 * @property {string | null} userAgent
 * @property {string | null} requestId
 * @property {Record<string, unknown> | null} details
 * @property {string} createdAt
 */

/**
 * @typedef {object} AuditQuery
 * @property {string} [q]
 * @property {string} [userId]
 * @property {'success' | 'failure' | 'denied'} [outcome]
 * @property {string} [action]
 * @property {string} [exclude] Leave out actions starting with this.
 * @property {string} [from]
 * @property {string} [to]
 * @property {number} [limit]
 */

/** @param {AuditQuery & { cursor?: string }} query */
const fetchPage = (query) =>
  request(() =>
    api.api.admin['audit-log'].$get({
      query: Object.fromEntries(
        Object.entries(query)
          .filter(([, value]) => value !== undefined && value !== '')
          .map(([key, value]) => [key, String(value)]),
      ),
    }),
  )

/** The audit log, a page at a time, newest first. */
export const useAuditStore = defineStore('audit', () => {
  /** @type {import('vue').ShallowRef<AuditEntry[]>} */
  const entries = shallowRef([])
  /** @type {import('vue').ShallowRef<string | null>} */
  const nextCursor = shallowRef(null)
  const loading = shallowRef(false)
  /** @type {AuditQuery} */
  let current = {}
  let latest = 0

  /** Loads the first page for these filters. @param {AuditQuery} query */
  async function load(query) {
    current = query
    const ticket = ++latest
    loading.value = true
    try {
      const page = await fetchPage(query)
      if (ticket !== latest) return
      entries.value = /** @type {AuditEntry[]} */ (page.items)
      nextCursor.value = page.nextCursor
    } finally {
      if (ticket === latest) loading.value = false
    }
  }

  /** Adds the next page. */
  async function more() {
    if (!nextCursor.value || loading.value) return
    const ticket = latest
    loading.value = true
    try {
      const page = await fetchPage({ ...current, cursor: nextCursor.value })
      if (ticket !== latest) return
      entries.value = [...entries.value, .../** @type {AuditEntry[]} */ (page.items)]
      nextCursor.value = page.nextCursor
    } finally {
      if (ticket === latest) loading.value = false
    }
  }

  /**
   * Every entry for these filters, up to a limit, for a CSV download.
   *
   * @param {AuditQuery} query
   * @param {number} [max]
   */
  async function all(query, max = 5000) {
    /** @type {AuditEntry[]} */
    const rows = []
    /** @type {string | undefined} */
    let cursor
    do {
      const page = await fetchPage({ ...query, limit: 200, cursor })
      rows.push(.../** @type {AuditEntry[]} */ (page.items))
      cursor = page.nextCursor ?? undefined
    } while (cursor && rows.length < max)
    return rows
  }

  return { entries, nextCursor, loading, load, more, all }
})

/**
 * A few entries for a card, without touching the audit page's list.
 *
 * @param {AuditQuery} query
 * @returns {Promise<AuditEntry[]>}
 */
export const recentEntries = async (query) =>
  /** @type {AuditEntry[]} */ ((await fetchPage(query)).items)
