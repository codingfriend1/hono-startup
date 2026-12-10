/**
 * Calls to the server. Reads use the typed Hono client (`hc`), so routes and their
 * query parameters autocomplete from the server's own definitions. Changes go to Better
 * Auth's admin endpoints, which ask for a passkey again when the sign-in is older than
 * sudo mode allows.
 */
import { hc } from 'hono/client'

/** @typedef {import('../../../src/index.js').AppType} AppType */

/**
 * A failed request, from the server's Problem Details.
 */
export class ApiError extends Error {
  /**
   * @param {object} fields
   * @param {number} fields.status
   * @param {string} fields.code Such as `SESSION_NOT_FRESH`.
   * @param {string} fields.message For people.
   * @param {string | null} [fields.requestId] For finding the request in the logs.
   */
  constructor({ status, code, message, requestId = null }) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.requestId = requestId
  }
}

/** The typed client for this app's own routes, on the same origin as the panel. */
export const api = /** @type {ReturnType<typeof hc<AppType>>} */ (
  /** @type {unknown} */ (
    hc(globalThis.location?.origin ?? 'http://localhost', { init: { credentials: 'same-origin' } })
  )
)

/** @type {(() => void) | undefined} */
let onPasskeyRequired
/** @type {(() => Promise<boolean>) | undefined} */
let confirmIdentity

/**
 * Connects the API to the app: where to go when admin access needs a passkey sign-in, and
 * how to ask the admin to confirm with their passkey (sudo mode). Called once at startup.
 *
 * @param {{ passkeyRequired: () => void, confirm: () => Promise<boolean> }} handlers
 */
export function connectApi(handlers) {
  onPasskeyRequired = handlers.passkeyRequired
  confirmIdentity = handlers.confirm
}

/** "session-not-fresh" and "SESSION_NOT_FRESH" are both SESSION_NOT_FRESH. @param {unknown} code */
const normalize = (code) =>
  typeof code === 'string' && code ? code.toUpperCase().replace(/[\s-]+/g, '_') : ''

/**
 * @typedef {{ ok: boolean, status: number, headers: Headers, clone(): { json(): Promise<unknown> } }} AnyResponse
 */

/**
 * The error a response carries, or null when it succeeded.
 *
 * @param {AnyResponse} response
 */
async function problemOf(response) {
  if (response.ok) return null
  /** @type {any} */
  const body = await response
    .clone()
    .json()
    .catch(() => ({}))
  const fieldError = Array.isArray(body.errors) ? body.errors[0]?.message : undefined
  return new ApiError({
    status: response.status,
    code: normalize(body.code) || `HTTP_${response.status}`,
    message:
      fieldError ??
      body.detail ??
      body.message ??
      (response.status >= 500
        ? 'The server had a problem. Try again in a moment.'
        : 'That request did not work.'),
    requestId: response.headers.get('x-request-id'),
  })
}

/**
 * Sends a request and returns its JSON. Throws `ApiError` when it fails. When admin access
 * needs a passkey sign-in, sends the admin to sign in with one.
 *
 * @template T
 * @param {() => Promise<AnyResponse & { json(): Promise<T> }>} send
 * @returns {Promise<T>}
 */
export async function request(send) {
  let response
  try {
    response = await send()
  } catch {
    throw new ApiError({
      status: 0,
      code: 'NETWORK_ERROR',
      message: "Couldn't reach the server. Check your connection and try again.",
    })
  }
  const problem = await problemOf(response)
  if (problem?.code === 'ADMIN_PASSKEY_REQUIRED') onPasskeyRequired?.()
  if (problem) throw problem
  return response.json()
}

/**
 * Runs a Better Auth admin action, such as `ban-user`. When the sign-in is too old for
 * changes, asks the admin to confirm with their passkey and tries once more.
 *
 * @param {string} endpoint The part after `/api/auth/admin/`.
 * @param {Record<string, unknown>} body
 * @returns {Promise<any>}
 */
export async function adminAction(endpoint, body) {
  const send = () =>
    fetch(`/api/auth/admin/${endpoint}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  try {
    return await request(send)
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== 'SESSION_NOT_FRESH') throw error
    if (!(await confirmIdentity?.())) {
      throw new ApiError({ status: 0, code: 'CANCELLED', message: 'Nothing was changed.' })
    }
    return request(send)
  }
}
