import { describe, expect, it } from 'vitest'
import { setup } from '../test/setup.js'

const json = { 'content-type': 'application/json' }

describe('auth', () => {
  it('signs in with an email code', async () => {
    const { signIn } = await setup()
    expect(await signIn('code@example.com')).toMatch(/session_token=/)
  })

  it('signs in with a magic link', async () => {
    const { request, emails } = await setup()
    await request('/api/auth/sign-in/magic-link', {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ email: 'link@example.com', callbackURL: 'http://localhost/home' }),
    })
    const link = new URL(emails.at(-1)?.text.match(/https?:\/\/\S+/)?.[0] ?? '')
    expect(link.pathname).toBe('/api/auth/magic-link/verify')

    const response = await request(link.pathname + link.search)
    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe('http://localhost/home')
    const cookie = response.headers.get('set-cookie')?.split(';')[0] ?? ''
    expect((await request('/notes', { headers: { cookie } })).status).toBe(200)
  })

  it('makes people in ADMIN_EMAILS admins when they sign up', async () => {
    const { request, signIn } = await setup({ ADMIN_EMAILS: 'Boss@example.com' })
    const listUsers = (/** @type {string} */ cookie) =>
      request('/api/auth/admin/list-users', { headers: { cookie } })

    expect((await listUsers(await signIn('boss@example.com'))).status).toBe(200)
    expect((await listUsers(await signIn('someone@example.com'))).status).toBe(403)
  })

  it('returns auth errors as problem details', async () => {
    const { request } = await setup()
    const response = await request('/api/auth/sign-in/email-otp', {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ email: 'nobody@example.com', otp: '000000' }),
    })
    expect(response.headers.get('content-type')).toContain('application/problem+json')
  })
})
