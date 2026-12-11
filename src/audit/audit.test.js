import { describe, expect, it } from 'vitest'
import { setup } from '../../test/setup.js'
import { auditLog } from './audit-log.table.js'

const json = { 'content-type': 'application/json' }

/** @param {any} db */
const entries = async (db) => /** @type {any[]} */ (await db.select().from(auditLog))

/** @param {any[]} rows @param {string} action */
const find = (rows, action) => rows.filter((row) => row.action === action)

describe('audit log', () => {
  it('records sign-ins and failed sign-ins, without codes', async () => {
    const { request, signIn, db } = await setup()
    await signIn('person@example.com')
    await request('/api/auth/sign-in/email-otp', {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ email: 'person@example.com', otp: '000000' }),
    })

    const rows = await entries(db)
    const [success, failure] = find(rows, 'auth /sign-in/email-otp')
    expect(success).toMatchObject({ outcome: 'success', status: 200 })
    expect(success.actorId).toBeTruthy()
    expect(failure).toMatchObject({ outcome: 'failure', actorId: null })
    expect(failure.details).toEqual({ email: 'person@example.com' })
    expect(failure.email).toBe('person@example.com')
    expect(JSON.stringify(rows)).not.toContain('000000')
    expect(find(rows, 'auth /get-session')).toHaveLength(0)
  })

  it('records changes to data, but not a user reading their own', async () => {
    const { request, signIn, db } = await setup()
    const cookie = await signIn()
    await request('/notes', {
      method: 'POST',
      headers: { ...json, cookie },
      body: JSON.stringify({ title: 'Hello' }),
    })
    await request('/notes', { headers: { cookie } })

    const rows = await entries(db)
    expect(find(rows, 'POST /notes')).toMatchObject([{ outcome: 'success', status: 201 }])
    expect(find(rows, 'GET /notes')).toHaveLength(0)
  })

  it('records admin actions with the admin and the user they affected', async () => {
    const { request, signIn, signInAdmin, db } = await setup()
    await signIn('someone@example.com')
    const admin = await signInAdmin('boss@example.com')
    const [someone] = find(await entries(db), 'auth /sign-in/email-otp')

    const response = await request('/api/auth/admin/update-user', {
      method: 'POST',
      headers: { ...json, cookie: admin },
      body: JSON.stringify({ userId: someone.actorId, data: { emailSignInEnabled: true } }),
    })
    expect(response.status).toBe(200)

    const [change] = find(await entries(db), 'auth /admin/update-user')
    expect(change).toMatchObject({
      outcome: 'success',
      targetId: someone.actorId,
      details: { changed: ['emailSignInEnabled'], emailSignInEnabled: true },
    })
    expect(change.actorId).not.toBe(someone.actorId)
  })

  it('lets admins read the log, and no one else', async () => {
    const { request, signIn, signInAdmin } = await setup()
    const admin = await signInAdmin('boss@example.com')
    const user = await signIn('someone@example.com')

    const response = await request('/api/admin/audit-log?outcome=success', {
      headers: { cookie: admin },
    })
    expect(response.status).toBe(200)
    const page = /** @type {any} */ (await response.json())
    expect(page.items.length).toBeGreaterThan(0)
    expect(page.items[0].createdAt).toMatch(/^\d{4}-/)

    expect((await request('/api/admin/audit-log', { headers: { cookie: user } })).status).toBe(403)
  })

  it('records denied requests', async () => {
    const { request, signIn, db } = await setup()
    const cookie = await signIn()
    await request('/api/admin/audit-log', { headers: { cookie } })
    expect(find(await entries(db), 'GET /api/admin/audit-log')).toMatchObject([
      { outcome: 'denied', status: 403 },
    ])
  })

  it('records a magic link sign-in as a success, and a used link as a failure', async () => {
    const { request, emails, db } = await setup()
    await request('/api/auth/sign-in/magic-link', {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ email: 'link@example.com', callbackURL: 'http://localhost/home' }),
    })
    const link = new URL(emails.at(-1)?.text.match(/https?:\/\/\S+/)?.[0] ?? '')
    await request(link.pathname + link.search)
    await request(link.pathname + link.search)
    expect(find(await entries(db), 'auth /magic-link/verify')).toMatchObject([
      { outcome: 'success', status: 302 },
      { outcome: 'failure', status: 302 },
    ])
  })
})
