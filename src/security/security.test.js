import { describe, expect, it } from 'vitest'
import { sql } from 'drizzle-orm'
import { setup } from '../../test/setup.js'
import { FAILED_SIGN_INS, BULK_DELETES } from './alerts.js'
import { deviceName } from './notices.js'

const json = { 'content-type': 'application/json' }
const MAC_CHROME =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'
const WINDOWS_FIREFOX =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0'

/** @param {Response} response */
const body = async (response) => /** @type {any} */ (await response.json())

/** A test app with a security contact, a staff member, and a person. */
async function withStaff(role = 'admin', env = {}) {
  const test = await setup({ SECURITY_EMAIL: 'security@example.com', ...env })
  await test.signIn('ada@example.com')
  await test.addPasskey('ada@example.com')
  const staff = await test.signIn(`${role}@example.com`, { role })
  await test.usePasskey(`${role}@example.com`)
  const post = (/** @type {string} */ path, /** @type {unknown} */ data, cookie = staff) =>
    test.request(path, {
      method: 'POST',
      headers: { ...json, cookie },
      body: JSON.stringify(data),
    })
  const get = (/** @type {string} */ path, cookie = staff) =>
    test.request(path, { headers: { cookie } })
  /** @param {string} email */
  const idOf = async (email) =>
    /** @type {{ id: string }} */ (
      (await test.db.all(sql`select id from "user" where email = ${email}`))[0]
    ).id
  /** @param {string} to */
  const emailsTo = (to) => test.emails.filter((email) => email.to === to)
  return { ...test, staff, post, get, idOf, emailsTo }
}

/**
 * Signs in with an email code from a given browser.
 *
 * @param {Awaited<ReturnType<typeof setup>>} test
 * @param {string} email
 * @param {string} userAgent
 */
async function signInFrom({ request, emails }, email, userAgent) {
  const headers = { ...json, 'user-agent': userAgent }
  await request('/api/auth/email-otp/send-verification-otp', {
    method: 'POST',
    headers,
    body: JSON.stringify({ email, type: 'sign-in' }),
  })
  const otp = emails.at(-1)?.text.match(/\d{6}/)?.[0]
  return request('/api/auth/sign-in/email-otp', {
    method: 'POST',
    headers,
    body: JSON.stringify({ email, otp }),
  })
}

describe('staff roles', () => {
  it('lets viewers look but not change anything', async () => {
    const { get, post, idOf } = await withStaff('viewer')
    expect((await get('/api/admin/users')).status).toBe(200)
    expect((await get('/api/admin/audit-log')).status).toBe(200)
    const info = await body(await get('/api/admin/info'))
    expect(info.role).toBe('viewer')
    expect(info.can).toMatchObject({ ban: false, delete: false, exportData: false })

    const ada = await idOf('ada@example.com')
    expect((await post('/api/auth/admin/ban-user', { userId: ada })).status).toBe(403)
    expect((await post('/api/auth/admin/set-role', { userId: ada, role: 'admin' })).status).toBe(
      403,
    )
    expect((await get(`/api/admin/users/${ada}/export`)).status).toBe(403)
  })

  it('lets support ban and recover people, but not delete or change roles', async () => {
    const { post, get, idOf } = await withStaff('support')
    const ada = await idOf('ada@example.com')
    expect((await post('/api/auth/admin/ban-user', { userId: ada })).status).toBe(200)
    expect((await post('/api/auth/admin/unban-user', { userId: ada })).status).toBe(200)
    const update = await post('/api/auth/admin/update-user', {
      userId: ada,
      data: { emailSignInEnabled: false },
    })
    expect(update.status).toBe(200)
    expect((await get(`/api/admin/users/${ada}/export`)).status).toBe(200)
    expect((await post('/api/auth/admin/remove-user', { userId: ada })).status).toBe(403)
    expect((await post('/api/auth/admin/set-role', { userId: ada, role: 'admin' })).status).toBe(
      403,
    )
    // Changing a role through update-user needs the set-role permission too.
    const sneaky = await post('/api/auth/admin/update-user', {
      userId: ada,
      data: { role: 'admin' },
    })
    expect(sneaky.status).toBe(403)
  })

  it("keeps support from changing other staff's accounts", async () => {
    const test = await withStaff('support')
    await test.signIn('boss@example.com', { role: 'admin' })
    const boss = await test.idOf('boss@example.com')
    const response = await test.post('/api/auth/admin/ban-user', { userId: boss })
    expect(response.status).toBe(403)
    expect((await body(response)).code).toBe('staff-target')
  })

  it('filters users by role', async () => {
    const test = await withStaff('admin')
    await test.signIn('helper@example.com', { role: 'support' })
    const emails = async (/** @type {string} */ role) =>
      (await body(await test.get(`/api/admin/users?role=${role}&sort=email&order=asc`))).items.map(
        (/** @type {any} */ u) => u.email,
      )
    expect(await emails('staff')).toEqual(['admin@example.com', 'helper@example.com'])
    expect(await emails('support')).toEqual(['helper@example.com'])
    expect(await emails('user')).toEqual(['ada@example.com'])
  })
})

describe('security emails to people', () => {
  it('names devices without versions', () => {
    expect(deviceName(MAC_CHROME)).toBe('Chrome on macOS')
    expect(deviceName(WINDOWS_FIREFOX)).toBe('Firefox on Windows')
    expect(deviceName(null)).toBe('an unknown device')
  })

  it('emails about a sign-in from a new device, but not the first or a known one', async () => {
    const test = await setup()
    const newSignIn = () =>
      test.emails.filter((email) => email.subject.startsWith('New sign-in')).length
    await signInFrom(test, 'eve@example.com', MAC_CHROME)
    expect(newSignIn()).toBe(0)
    await signInFrom(test, 'eve@example.com', MAC_CHROME.replace('140.0', '141.0'))
    expect(newSignIn()).toBe(0)
    await signInFrom(test, 'eve@example.com', WINDOWS_FIREFOX)
    expect(newSignIn()).toBe(1)
    expect(test.emails.at(-1)?.text).toContain('Firefox on Windows')
  })

  it('emails when staff change email sign-in, and alerts on recovery', async () => {
    const { post, idOf, emailsTo } = await withStaff('support')
    const ada = await idOf('ada@example.com')
    const set = (/** @type {boolean} */ value) =>
      post('/api/auth/admin/update-user', { userId: ada, data: { emailSignInEnabled: value } })
    await set(false)
    expect(emailsTo('ada@example.com').at(-1)?.subject).toMatch(/turned off/)
    expect(emailsTo('security@example.com')).toHaveLength(0)

    await set(true)
    expect(emailsTo('ada@example.com').at(-1)?.subject).toMatch(/turned on/)
    expect(emailsTo('security@example.com').at(-1)?.subject).toMatch(
      /Email sign-in turned back on for ada@example.com/,
    )
  })

  it('emails people when they turn email sign-in off themselves', async () => {
    const test = await setup()
    const cookie = await test.signIn('pat@example.com')
    await test.addPasskey('pat@example.com')
    await test.request('/api/auth/update-user', {
      method: 'POST',
      headers: { ...json, cookie },
      body: JSON.stringify({ emailSignInEnabled: false }),
    })
    expect(test.emails.at(-1)).toMatchObject({
      to: 'pat@example.com',
      subject: expect.stringMatching(/turned off/),
    })
  })

  it("emails the old address when an admin changes someone's email", async () => {
    const { post, idOf, emailsTo } = await withStaff('admin')
    const ada = await idOf('ada@example.com')
    const response = await post('/api/auth/admin/update-user', {
      userId: ada,
      data: { email: 'ada.new@example.com' },
    })
    expect(response.status).toBe(200)
    const [notice] = emailsTo('ada@example.com').filter((e) => e.subject.includes('was changed'))
    expect(notice.text).toContain('ada.new@example.com')
  })
})

describe('security alerts', () => {
  it('alerts on new staff, and tells the person', async () => {
    const { post, idOf, emailsTo } = await withStaff('admin')
    const ada = await idOf('ada@example.com')
    await post('/api/auth/admin/set-role', { userId: ada, role: 'support' })
    expect(emailsTo('security@example.com').at(-1)?.subject).toBe(
      '[Test App security] ada@example.com now has the support role',
    )
    expect(emailsTo('ada@example.com').at(-1)?.subject).toBe('Your Test App access changed')
  })

  it('alerts when someone joins as an admin from ADMIN_EMAILS', async () => {
    const test = await setup({
      SECURITY_EMAIL: 'security@example.com',
      ADMIN_EMAILS: 'founder@example.com',
    })
    await test.signIn('founder@example.com')
    expect(test.emails.some((e) => e.to === 'security@example.com')).toBe(true)
  })

  it('alerts once on a spike of failed sign-ins', async () => {
    const test = await setup({ SECURITY_EMAIL: 'security@example.com' })
    for (let i = 0; i < FAILED_SIGN_INS + 3; i++) {
      await test.request('/api/auth/sign-in/email-otp', {
        method: 'POST',
        headers: json,
        body: JSON.stringify({ email: `guess${i}@example.com`, otp: '000000' }),
      })
    }
    const alerts = test.emails.filter((e) => e.to === 'security@example.com')
    expect(alerts).toHaveLength(1)
    expect(alerts[0].subject).toMatch(/failed sign-ins in 15 minutes/)
  })

  it('alerts on bulk deletes', async () => {
    const test = await withStaff('admin')
    for (let i = 0; i < BULK_DELETES; i++) {
      await test.signIn(`temp${i}@example.com`)
      await test.post('/api/auth/admin/remove-user', {
        userId: await test.idOf(`temp${i}@example.com`),
      })
    }
    const alerts = test.emailsTo('security@example.com')
    expect(alerts.map((e) => e.subject)).toEqual([
      `[Test App security] admin@example.com deleted ${BULK_DELETES} accounts in an hour`,
    ])
  })

  it('alerts once per hour on account recovery requests', async () => {
    const test = await withStaff('admin')
    await test.run(sql`update "user" set email_sign_in_enabled = 0 where email = 'ada@example.com'`)
    for (let i = 0; i < 2; i++) {
      await test.request('/api/auth/email-otp/send-verification-otp', {
        method: 'POST',
        headers: json,
        body: JSON.stringify({ email: 'ada@example.com', type: 'sign-in' }),
      })
    }
    expect(test.emailsTo('security@example.com').map((e) => e.subject)).toEqual([
      '[Test App security] Account recovery email sent to ada@example.com',
    ])
    const recorded = await test.db.all(
      sql`select action from audit_log where action like 'alert %' order by id`,
    )
    expect(recorded).toEqual([{ action: 'alert recovery-request' }])
  })

  it('records alerts even when no security contact is set', async () => {
    const test = await withStaff('admin', { SECURITY_EMAIL: undefined })
    await test.post('/api/auth/admin/set-role', {
      userId: await test.idOf('ada@example.com'),
      role: 'viewer',
    })
    const rows = await test.db.all(sql`select action from audit_log where action like 'alert %'`)
    expect(rows).toEqual([{ action: 'alert new-staff' }])
  })
})

describe('data export', () => {
  it('gives people a copy of their own data', async () => {
    const test = await setup()
    const cookie = await test.signIn('kim@example.com')
    await test.request('/notes', {
      method: 'POST',
      headers: { ...json, cookie },
      body: JSON.stringify({ title: 'Hello', body: 'World' }),
    })
    const response = await test.request('/api/account/export', { headers: { cookie } })
    expect(response.status).toBe(200)
    expect(response.headers.get('content-disposition')).toContain('attachment')
    const data = await body(response)
    expect(data.account.email).toBe('kim@example.com')
    expect(data.notes).toEqual([expect.objectContaining({ title: 'Hello', body: 'World' })])
    expect(data.sessions).toHaveLength(1)
    expect(JSON.stringify(data)).not.toMatch(/"token"|publicKey/)
    expect(data.activity.map((/** @type {any} */ a) => a.action)).toContain(
      'auth /sign-in/email-otp',
    )
  })

  it('needs a recent sign-in for staff exports', async () => {
    const test = await setup()
    await test.signIn('kim@example.com')
    const admin = await test.signInAdmin('boss@example.com', { signedInMinutesAgo: 20 })
    const [{ id }] = /** @type {{ id: string }[]} */ (
      await test.db.all(sql`select id from "user" where email = 'kim@example.com'`)
    )
    const response = await test.request(`/api/admin/users/${id}/export`, {
      headers: { cookie: admin },
    })
    expect(response.status).toBe(403)
    expect((await body(response)).code).toBe('session-not-fresh')
  })
})
