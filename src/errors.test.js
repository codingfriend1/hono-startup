import { describe, expect, it } from 'vitest'
import { createTestApp } from '../test/helpers.js'

describe('errors', () => {
  it('returns unknown routes as a 404 problem', async () => {
    const { request } = await createTestApp()
    const response = await request('/nope')
    expect(response.status).toBe(404)
    expect(response.headers.get('content-type')).toContain('application/problem+json')
    expect(await response.json()).toMatchObject({
      type: '/problems/not-found',
      status: 404,
      code: 'not-found',
      instance: '/nope',
    })
  })

  it('returns auth errors as problems', async () => {
    const { request } = await createTestApp()
    const response = await request('/auth/sign-in/email-otp', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'user@example.com', otp: '000000' }),
    })
    expect(response.headers.get('content-type')).toContain('application/problem+json')
    expect(await response.json()).toMatchObject({
      status: response.status,
      code: expect.any(String),
    })
  })

  it('rejects bodies over 1 MB with a 413 problem', async () => {
    const { request, signIn } = await createTestApp()
    const cookie = await signIn()
    const response = await request('/notes', {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'big', body: 'x'.repeat(1024 * 1024) }),
    })
    expect(response.status).toBe(413)
    expect(await response.json()).toMatchObject({ code: 'payload-too-large' })
  })
})
