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
    connectApi({ passkeyRequired, confirm: async () => true })
    await request(async () => reply(403, { code: 'ADMIN_PASSKEY_REQUIRED' })).catch(() => {})
    expect(passkeyRequired).toHaveBeenCalledOnce()
  })
})

describe('adminAction', () => {
  it('asks for the passkey and retries once when the sign-in is too old', async () => {
    const confirm = vi.fn(async () => true)
    connectApi({ passkeyRequired: () => {}, confirm })
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(reply(403, { code: 'SESSION_NOT_FRESH' }))
      .mockResolvedValueOnce(reply(200, { user: { id: 'u1' } }))
    vi.stubGlobal('fetch', fetch)
    expect(await adminAction('ban-user', { userId: 'u1' })).toEqual({ user: { id: 'u1' } })
    expect(confirm).toHaveBeenCalledOnce()
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('changes nothing when the admin cancels', async () => {
    connectApi({ passkeyRequired: () => {}, confirm: async () => false })
    const fetch = vi.fn().mockResolvedValue(reply(403, { code: 'SESSION_NOT_FRESH' }))
    vi.stubGlobal('fetch', fetch)
    const error = await adminAction('ban-user', { userId: 'u1' }).catch((e) => e)
    expect(error.code).toBe('CANCELLED')
    expect(fetch).toHaveBeenCalledOnce()
  })
})
