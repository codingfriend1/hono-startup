import { hc } from 'hono/client'

/** @typedef {import('./app.js').AppType} AppType */

/**
 * Typed API client for frontends and tests. Every route, input, and response is autocompleted.
 *
 * @example
 * const api = createClient('https://api.example.com', { init: { credentials: 'include' } })
 * const response = await api.notes.$post({ json: { title: 'Hello' } })
 *
 * @param {string} baseUrl
 * @param {import('hono/client').ClientRequestOptions} [options]
 * @returns {ReturnType<typeof hc<AppType>>}
 */
export const createClient = (baseUrl, options) => /** @type {any} */ (hc(baseUrl, options))
