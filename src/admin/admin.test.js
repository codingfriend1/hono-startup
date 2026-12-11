import { describe, expect, it } from 'vitest'
import { sql } from 'drizzle-orm'
import { setup } from '../../test/setup.js'

const json = { 'content-type': 'application/json' }

/** @param {Response} response */
const body = async (response) => /** @type {any} */ (await response.json())

/** A test app with an admin and two people, one of them banned. */
async function withPeople() {
  const test = await setup()
  await test.signIn('ada@example.com')
  await test.signIn('bob@example.com')
  await test.addPasskey('ada@example.com')
  const admin = await test.signInAdmin('boss@example.com')
  const get = (/** @type {string} */ path) => test.request(path, { headers: { cookie: admin } })
  const post = (/** @type {string} */ path, /** @type {unknown} */ data) =>
    test.request(path, {
      method: 'POST',
      headers: { ...json, cookie: admin },
      body: JSON.stringify(data),
    })
  const users = (await body(await get('/api/admin/users'))).items
  const idOf = (/** @type {string} */ email) =>
    users.find((/** @type {any} */ u) => u.email === email).id
  await post('/api/auth/admin/ban-user', { userId: idOf('bob@example.com'), banReason: 'Spam' })
  return { ...test, admin, get, post, idOf }
}

describe('admin sessions', () => {
  it('records how each session signed in', async () => {
    const { signIn, db } = await setup()
    await signIn('person@example.com')
    const rows = await db.all(sql`select sign_in_method as method from session`)
    expect(rows).toEqual([{ method: 'email-otp' }])
  })

  it('needs a passkey sign-in for admin requests', async () => {
    const { request, signIn } = await setup({ ADMIN_EMAILS: 'boss@example.com' })
    const cookie = await signIn('boss@example.com')
    for (const path of ['/api/admin/users', '/api/auth/admin/list-users']) {
      const response = await request(path, { headers: { cookie } })
      expect(response.status).toBe(403)
      expect((await body(response)).code).toBe('admin-passkey-required')
    }
  })

  it('needs a recent sign-in for changes, but not for reading', async () => {
    const { request, signIn, signInAdmin } = await setup()
    await signIn('someone@example.com')
    const admin = await signInAdmin('boss@example.com', { signedInMinutesAgo: 20 })
    const list = await request('/api/admin/users?q=someone', { headers: { cookie: admin } })
    expect(list.status).toBe(200)
    const [someone] = (await body(list)).items

    const ban = await request('/api/auth/admin/ban-user', {
      method: 'POST',
      headers: { ...json, cookie: admin },
      body: JSON.stringify({ userId: someone.id }),
    })
    expect(ban.status).toBe(403)
    expect((await body(ban)).code).toBe('session-not-fresh')
  })

  it("keeps people who aren't admins out", async () => {
    const { request, signIn, usePasskey } = await setup()
    const cookie = await signIn('plain@example.com')
    await usePasskey('plain@example.com')
    for (const path of ['/api/admin/users', '/api/admin/stats', '/api/admin/audit-log']) {
      expect((await request(path, { headers: { cookie } })).status).toBe(403)
    }
  })

  it('lets an admin add a first passkey from a code sign-in, but not more', async () => {
    const { request, signIn, addPasskey } = await setup({ ADMIN_EMAILS: 'boss@example.com' })
    const cookie = await signIn('boss@example.com')
    const options = () =>
      request('/api/auth/passkey/generate-register-options', { headers: { cookie } })
    expect((await options()).status).toBe(200)

    await addPasskey('boss@example.com')
    const response = await options()
    expect(response.status).toBe(403)
    expect((await body(response)).code).toBe('admin-passkey-required')
  })
})

describe('GET /api/admin/users', () => {
  it('lists users with their sign-in details', async () => {
    const { get } = await withPeople()
    const page = await body(await get('/api/admin/users?sort=email&order=asc'))
    expect(page.total).toBe(3)
    expect(page.items.map((/** @type {any} */ u) => u.email)).toEqual([
      'ada@example.com',
      'bob@example.com',
      'boss@example.com',
    ])
    expect(page.items[0]).toMatchObject({
      role: 'user',
      banned: false,
      emailSignInEnabled: true,
      passkeys: 1,
    })
    expect(page.items[0].lastActiveAt).toMatch(/^\d{4}-/)
  })

  it('filters by text, role, status, and email sign-in', async () => {
    const { get } = await withPeople()
    /** @param {string} query */
    const emails = async (query) =>
      (await body(await get(`/api/admin/users?${query}`))).items.map(
        (/** @type {any} */ u) => u.email,
      )
    expect(await emails('q=BO')).toEqual(['boss@example.com', 'bob@example.com'])
    expect(await emails('q=%25')).toEqual([])
    expect(await emails('role=admin')).toEqual(['boss@example.com'])
    expect(await emails('status=banned')).toEqual(['bob@example.com'])
    expect((await emails('status=active')).sort()).toEqual(['ada@example.com', 'boss@example.com'])
    expect(await emails('emailSignIn=off')).toEqual([])
  })

  it('pages with limit and offset', async () => {
    const { get } = await withPeople()
    const page = await body(await get('/api/admin/users?limit=2&offset=2&sort=email&order=asc'))
    expect(page).toMatchObject({ total: 3, items: [{ email: 'boss@example.com' }] })
  })
})

describe('GET /api/admin/users/:id', () => {
  it('shows a user with passkeys and sessions, without session tokens', async () => {
    const { get, idOf, request } = await withPeople()
    await request('/api/auth/sign-in/email-otp', {
      method: 'POST',
      headers: json,
      // Another case than the account's, which still counts as an attempt on it.
      body: JSON.stringify({ email: 'ADA@example.com', otp: '000000' }),
    })
    const ada = await body(await get(`/api/admin/users/${idOf('ada@example.com')}`))
    expect(ada.passkeyList).toMatchObject([{ name: 'Test key', backedUp: true }])
    expect(ada.sessions).toHaveLength(1)
    expect(ada.sessions[0]).toMatchObject({ signInMethod: 'email-otp' })
    expect(ada.signIns).toMatchObject({ last30Days: 1, failedLast30Days: 1 })
    expect(ada.signIns.lastAt).toMatch(/^\d{4}-/)
    expect(JSON.stringify(ada)).not.toContain('token')
  })

  it('shows ban details', async () => {
    const { get, idOf } = await withPeople()
    const bob = await body(await get(`/api/admin/users/${idOf('bob@example.com')}`))
    expect(bob).toMatchObject({ banned: true, banReason: 'Spam', sessions: [] })
  })

  it('answers 404 for an unknown id', async () => {
    const { get } = await withPeople()
    expect((await get('/api/admin/users/nobody')).status).toBe(404)
  })
})

describe('GET /api/admin/info', () => {
  it('names the app and its environment', async () => {
    const { get } = await withPeople()
    expect(await body(await get('/api/admin/info'))).toEqual({
      appName: 'Test App',
      environment: 'test',
      sudoMinutes: 15,
      role: 'admin',
      can: {
        ban: true,
        update: true,
        revokeSessions: true,
        delete: true,
        setRole: true,
        exportData: true,
        reviewAccess: true,
      },
    })
  })
})

describe('GET /api/admin/stats', () => {
  it('counts users and recent events', async () => {
    const { get, request } = await withPeople()
    await request('/api/auth/sign-in/email-otp', {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ email: 'ada@example.com', otp: '000000' }),
    })
    const stats = await body(await get('/api/admin/stats'))
    expect(stats.users).toEqual({
      total: 3,
      admins: 1,
      staff: 1,
      banned: 1,
      newThisWeek: 3,
      emailSignInOff: 0,
      withPasskey: 1,
    })
    expect(stats.last24Hours).toMatchObject({ signIns: 3, failedSignIns: 1, adminActions: 1 })
  })
})

describe('GET /api/admin/audit-log', () => {
  it('includes emails and filters by person, action, text, and time', async () => {
    const { get, idOf, request } = await withPeople()
    await request('/api/auth/sign-in/email-otp', {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ email: 'ada@example.com', otp: '000000' }),
    })
    /** @param {string} query */
    const entries = async (query) => (await body(await get(`/api/admin/audit-log?${query}`))).items

    const [ban] = await entries('action=auth%20/admin/ban-user')
    expect(ban).toMatchObject({ actorEmail: 'boss@example.com', targetEmail: 'bob@example.com' })

    const aboutBob = await entries(`userId=${idOf('bob@example.com')}`)
    expect(aboutBob.map((/** @type {any} */ e) => e.action)).toEqual([
      'auth /admin/ban-user',
      'auth /sign-in/email-otp',
      'auth /email-otp/send-verification-otp',
    ])

    // Attempts on someone's email while signed out count as their activity too.
    const aboutAda = await entries(`userId=${idOf('ada@example.com')}&outcome=failure`)
    expect(aboutAda).toMatchObject([{ action: 'auth /sign-in/email-otp', actorId: null }])

    // A failed sign-in has no actor, but is found by the email it tried.
    const ada = await entries('q=ADA@example')
    expect(ada.map((/** @type {any} */ e) => `${e.action} ${e.outcome}`)).toEqual([
      'auth /sign-in/email-otp failure',
      'auth /sign-in/email-otp success',
      'auth /email-otp/send-verification-otp success',
    ])

    const withoutViews = await entries('exclude=GET%20/api/admin')
    expect(withoutViews.some((/** @type {any} */ e) => e.action.startsWith('GET /api/admin'))).toBe(
      false,
    )
    expect(withoutViews.length).toBeGreaterThan(0)

    const future = new Date(Date.now() + 60_000).toISOString()
    expect(await entries(`from=${future}`)).toEqual([])
    expect((await entries(`to=${future}`)).length).toBeGreaterThan(3)
  })
})

describe('email sign-in setting', () => {
  it('needs a passkey before people turn it off', async () => {
    const { request, signIn } = await setup()
    const cookie = await signIn('self@example.com')
    const response = await request('/api/auth/update-user', {
      method: 'POST',
      headers: { ...json, cookie },
      body: JSON.stringify({ emailSignInEnabled: false }),
    })
    expect(response.status).toBe(400)
    expect((await body(response)).code).toBe('passkey-required')
  })
})

describe('POST /api/admin/users/{id}/reset-passkeys', () => {
  it("removes someone's passkeys, signs them out, and tells them", async () => {
    const { post, idOf, db, emails } = await withPeople()
    await db.run(sql`update "user" set email_sign_in_enabled = 0 where email = 'ada@example.com'`)
    const response = await post(`/api/admin/users/${idOf('ada@example.com')}/reset-passkeys`, {})
    expect(response.status).toBe(200)
    expect(await body(response)).toEqual({ removed: 1 })
    const [row] = await db.all(sql`select email_sign_in_enabled as on_, (select count(*) from
      passkey where user_id = u.id) as passkeys, (select count(*) from session where
      user_id = u.id) as sessions from "user" u where email = 'ada@example.com'`)
    expect(row).toEqual({ on_: 1, passkeys: 0, sessions: 0 })
    expect(emails.at(-1)).toMatchObject({ to: 'ada@example.com' })
    expect(emails.at(-1)?.subject).toMatch(/passkeys were reset/)
  })

  it('is for admins only, and not on yourself', async () => {
    const test = await withPeople()
    const own = await test.post(
      `/api/admin/users/${test.idOf('boss@example.com')}/reset-passkeys`,
      {},
    )
    expect(own.status).toBe(400)
    const helper = await test.signInAdmin('helper@example.com')
    await test.run(sql`update "user" set role = 'support' where email = 'helper@example.com'`)
    const denied = await test.request(
      `/api/admin/users/${test.idOf('ada@example.com')}/reset-passkeys`,
      { method: 'POST', headers: { cookie: helper } },
    )
    expect(denied.status).toBe(403)
  })
})
