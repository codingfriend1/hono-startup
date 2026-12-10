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
    const { request, signIn, usePasskey } = await setup({ ADMIN_EMAILS: 'Boss@example.com' })
    const listUsers = (/** @type {string} */ cookie) =>
      request('/api/auth/admin/list-users', { headers: { cookie } })

    const boss = await signIn('boss@example.com')
    await usePasskey('boss@example.com')
    const someone = await signIn('someone@example.com')
    await usePasskey('someone@example.com')
    expect((await listUsers(boss)).status).toBe(200)
    expect((await listUsers(someone)).status).toBe(403)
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

  describe('emailSignInEnabled', () => {
    /** @param {Awaited<ReturnType<typeof setup>>} app @param {string} email */
    const requestCode = async ({ request, emails }, email) => {
      const sent = emails.length
      const response = await request('/api/auth/email-otp/send-verification-otp', {
        method: 'POST',
        headers: json,
        body: JSON.stringify({ email, type: 'sign-in' }),
      })
      expect(await response.json()).toEqual({ success: true })
      return emails.length > sent ? emails.at(-1)?.text.match(/\d{6}/)?.[0] : undefined
    }
    /** @param {Awaited<ReturnType<typeof setup>>} app @param {string} email @param {string} otp */
    const useCode = ({ request }, email, otp) =>
      request('/api/auth/sign-in/email-otp', {
        method: 'POST',
        headers: json,
        body: JSON.stringify({ email, otp }),
      })

    it('lets people turn email sign-in off for their own account', async () => {
      const app = await setup()
      const cookie = await app.signIn('self@example.com')
      await app.addPasskey('self@example.com')
      const update = await app.request('/api/auth/update-user', {
        method: 'POST',
        headers: { ...json, cookie },
        body: JSON.stringify({ emailSignInEnabled: false }),
      })
      expect(update.status).toBe(200)

      const session = await app.request('/api/auth/get-session', { headers: { cookie } })
      expect((await session.json()).user.emailSignInEnabled).toBe(false)
      // Same response, so it doesn't reveal the setting, but the email has recovery steps, not a code.
      expect(await requestCode(app, 'self@example.com')).toBeUndefined()
      const notice = app.emails.at(-1)
      expect(notice?.to).toBe('self@example.com')
      expect(notice?.text).toContain('reply to this email to ask for account recovery')
      expect(notice).toMatchObject({ replyTo: 'test@example.com' })
    })

    it('rejects codes sent before email sign-in was turned off', async () => {
      const app = await setup({ ADMIN_EMAILS: 'boss@example.com' })
      const admin = await app.signInAdmin('boss@example.com')
      await app.signIn('late@example.com')
      const otp = (await requestCode(app, 'late@example.com')) ?? ''

      const users = await app.request('/api/auth/admin/list-users', { headers: { cookie: admin } })
      const { id } = (await users.json()).users.find(
        (/** @type {{ email: string }} */ u) => u.email === 'late@example.com',
      )
      const setEnabled = (/** @type {boolean} */ emailSignInEnabled) =>
        app.request('/api/auth/admin/update-user', {
          method: 'POST',
          headers: { ...json, cookie: admin },
          body: JSON.stringify({ userId: id, data: { emailSignInEnabled } }),
        })

      expect((await setEnabled(false)).status).toBe(200)
      expect((await useCode(app, 'late@example.com', otp)).status).toBe(403)

      expect((await setEnabled(true)).status).toBe(200)
      const fresh = (await requestCode(app, 'late@example.com')) ?? ''
      expect((await useCode(app, 'late@example.com', fresh)).status).toBe(200)
    })

    it('does not let non-admins change other accounts', async () => {
      const app = await setup()
      const cookie = await app.signIn('plain@example.com')
      const response = await app.request('/api/auth/admin/update-user', {
        method: 'POST',
        headers: { ...json, cookie },
        body: JSON.stringify({ userId: 'someone', data: { emailSignInEnabled: false } }),
      })
      expect(response.status).toBe(403)
    })

    it('sends recovery steps instead of magic links too', async () => {
      const app = await setup()
      const cookie = await app.signIn('links@example.com')
      await app.addPasskey('links@example.com')
      await app.request('/api/auth/update-user', {
        method: 'POST',
        headers: { ...json, cookie },
        body: JSON.stringify({ emailSignInEnabled: false }),
      })
      const sent = app.emails.length
      const response = await app.request('/api/auth/sign-in/magic-link', {
        method: 'POST',
        headers: json,
        body: JSON.stringify({ email: 'links@example.com', callbackURL: 'http://localhost/home' }),
      })
      expect(await response.json()).toEqual({ status: true })
      expect(app.emails.length).toBe(sent + 1)
      expect(app.emails.at(-1)?.text).toContain('reply to this email to ask for account recovery')
      expect(app.emails.at(-1)?.text).not.toContain('/magic-link/verify')
    })
  })

  describe('changing email', () => {
    /** @param {Awaited<ReturnType<typeof setup>>} app @param {string} path @param {string} cookie @param {object} body */
    const post = (app, path, cookie, body) =>
      app.request(`/api/auth/email-otp/${path}`, {
        method: 'POST',
        headers: { ...json, cookie },
        body: JSON.stringify(body),
      })

    it('sends a code to the new address and changes the email', async () => {
      const app = await setup()
      const cookie = await app.signIn('old@example.com')
      const requested = await post(app, 'request-email-change', cookie, {
        newEmail: 'new@example.com',
      })
      expect(requested.status).toBe(200)
      const email = app.emails.at(-1)
      expect(email?.to).toBe('new@example.com')
      expect(email?.subject).toContain('Confirm your new')
      const otp = email?.text.match(/\d{6}/)?.[0]

      const changed = await post(app, 'change-email', cookie, { newEmail: 'new@example.com', otp })
      expect(changed.status).toBe(200)
      const session = await app.request('/api/auth/get-session', { headers: { cookie } })
      expect((await session.json()).user.email).toBe('new@example.com')
    })

    it('needs a recent sign-in', async () => {
      const app = await setup()
      const cookie = await app.signIn('stale@example.com')
      const { sql } = await import('drizzle-orm')
      app.db.run(sql`update "session" set created_at = ${Date.now() - 2 * 24 * 60 * 60 * 1000}`)

      const response = await post(app, 'request-email-change', cookie, {
        newEmail: 'other@example.com',
      })
      expect(response.status).toBe(403)
      expect((await response.json()).code).toBe('session-not-fresh')
    })
  })
})

describe('admin powers', () => {
  it("doesn't let admins impersonate users", async () => {
    const { request, signIn, signInAdmin } = await setup()
    await signIn('someone@example.com')
    const admin = await signInAdmin('boss@example.com')
    const users = /** @type {any} */ (
      await (await request('/api/auth/admin/list-users', { headers: { cookie: admin } })).json()
    )
    const someone = users.users.find((/** @type {any} */ u) => u.email === 'someone@example.com')

    const response = await request('/api/auth/admin/impersonate-user', {
      method: 'POST',
      headers: { ...json, cookie: admin },
      body: JSON.stringify({ userId: someone.id }),
    })
    expect(response.status).toBe(403)
  })
})

describe('deleting an account', () => {
  it('deletes the account and its notes after the emailed link is opened', async () => {
    const { request, signIn, emails } = await setup()
    const cookie = await signIn('leaving@example.com')
    await request('/notes', {
      method: 'POST',
      headers: { ...json, cookie },
      body: JSON.stringify({ title: 'Mine' }),
    })

    const asked = await request('/api/auth/delete-user', {
      method: 'POST',
      headers: { ...json, cookie },
      body: JSON.stringify({}),
    })
    expect(await asked.json()).toMatchObject({ message: 'Verification email sent' })
    // Nothing is deleted until the link is opened.
    expect((await request('/notes', { headers: { cookie } })).status).toBe(200)

    const link = new URL(emails.at(-1)?.text.match(/https?:\/\/\S+/)?.[0] ?? '')
    expect(link.pathname).toBe('/api/auth/delete-user/callback')
    const deleted = await request(link.pathname + link.search, { headers: { cookie } })
    expect(deleted.status).toBe(302) // to the callbackURL the client passed, or /

    expect((await request('/notes', { headers: { cookie } })).status).toBe(401)
    // Signing in again makes a new, empty account.
    const again = await signIn('leaving@example.com')
    const notes = /** @type {any} */ (
      await (await request('/notes', { headers: { cookie: again } })).json()
    )
    expect(notes.items).toHaveLength(0)
  })
})
