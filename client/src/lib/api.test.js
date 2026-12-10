import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, adminAction, connectApi, request } from './api.js'

/** @param {number} status @param {unknown} body */
const reply = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'x-request-id': 'req-1' },
  })

afterEach(() => vi.unstubAllGlobals())

describe('request', () => {
  it('returns the JSON of a success', async () => {
    expect(await request(async () => reply(200, { ok: 1 }))).toEqual({ ok: 1 })
  })

  it('turns Problem Details into an ApiError', async () => {
    const error = await request(async () =>
      reply(403, { code: 'session-not-fresh', detail: 'Confirm it is you.' }),
    ).catch((e) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({
      status: 403,
      code: 'SESSION_NOT_FRESH',
      message: 'Confirm it is you.',
      requestId: 'req-1',
    })
  })

  it('reports a network failure plainly', async () => {
    const error = await request(() => Promise.reject(new TypeError('fetch failed'))).catch((e) => e)
    expect(error.code).toBe('NETWORK_ERROR')
  })

  it('sends the admin to the passkey step when one is required', async () => {
    const passkeyRequired = vi.fn()
    connectApi({ passkeyRequired })
    await request(async () => reply(403, { code: 'ADMIN_PASSKEY_REQUIRED' })).catch(() => {})
    expect(passkeyRequired).toHaveBeenCalledOnce()
  })
})

describe('adminAction', () => {
  it('returns the data of a change', async () => {
    expect(await adminAction(Promise.resolve({ data: { id: 'u1' }, error: null }))).toEqual({
      id: 'u1',
    })
  })

  it('reports a cancelled passkey check as nothing changed', async () => {
    const error = await adminAction(
      Promise.resolve({ data: null, error: { code: 'SESSION_NOT_FRESH', message: 'Too old' } }),
    ).catch((e) => e)
    expect(error).toMatchObject({ code: 'CANCELLED', message: 'Nothing was changed.' })
  })

  it('sends the admin to the passkey step when one is required', async () => {
    const passkeyRequired = vi.fn()
    connectApi({ passkeyRequired })
    const error = await adminAction(
      Promise.resolve({
        data: null,
        error: { code: 'ADMIN_PASSKEY_REQUIRED', message: 'Use a passkey' },
      }),
    ).catch((e) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error.code).toBe('ADMIN_PASSKEY_REQUIRED')
    expect(passkeyRequired).toHaveBeenCalledOnce()
  })
})
