import { describe, expect, it } from 'vitest'
import { setup } from '../../test/setup.js'
import { migrationNames } from '../../scripts/list-migrations.js'
import { runDailySteps } from '../jobs/daily.js'
import { MIGRATIONS } from './migrations.js'

describe('GET /api/admin/health', () => {
  it('lists every migration in drizzle/', () => {
    // If this fails, run `node scripts/list-migrations.js` (npm run db:generate does it).
    expect(MIGRATIONS).toEqual(migrationNames())
  })

  it('shows versions, the daily job, and security settings', async () => {
    const test = await setup({ SECURITY_EMAIL: 'security@example.com' })
    const admin = await test.signInAdmin('boss@example.com')
    const health = async () =>
      /** @type {any} */ (
        await (await test.request('/api/admin/health', { headers: { cookie: admin } })).json()
      )
    const before = await health()
    expect(before.app).toMatchObject({ name: 'Test App', environment: 'test' })
    expect(before.dailyJob).toBeNull()
    const check = (/** @type {any} */ body, /** @type {string} */ name) =>
      body.checks.find((/** @type {any} */ c) => c.name === name)
    expect(check(before, 'Security alerts').ok).toBe(true)
    expect(check(before, 'Audit archive').ok).toBe(false)
    expect(check(before, 'Daily job')).toMatchObject({ ok: false, detail: 'Has not run yet' })

    await runDailySteps(test.db, test.env)
    const after = await health()
    expect(after.dailyJob.outcome).toBe('success')
    expect(check(after, 'Daily job').ok).toBe(true)
  })
})

describe('access review', () => {
  it('lists staff, flags stale ones, and records reviews', async () => {
    const test = await setup()
    await test.signIn('helper@example.com', { role: 'support' })
    await test.signIn('ada@example.com')
    const admin = await test.signInAdmin('boss@example.com')
    await test.db.run(
      `update "user" set created_at = ${Date.now() - 200 * 86_400_000} where email = 'helper@example.com'`,
    )
    await test.db.run(
      `update audit_log set created_at = ${Date.now() - 100 * 86_400_000} where actor_id = (select id from "user" where email = 'helper@example.com')`,
    )
    await test.db.run(
      `update session set updated_at = ${Date.now() - 100 * 86_400_000} where user_id = (select id from "user" where email = 'helper@example.com')`,
    )
    const get = async () =>
      /** @type {any} */ (
        await (
          await test.request('/api/admin/access-review', { headers: { cookie: admin } })
        ).json()
      )
    const before = await get()
    expect(before.staff.map((/** @type {any} */ s) => [s.email, s.role, s.stale])).toEqual([
      ['boss@example.com', 'admin', false],
      ['helper@example.com', 'support', true],
    ])
    expect(before.lastReview).toBeNull()

    const done = await test.request('/api/admin/access-review', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: admin },
      body: JSON.stringify({ notes: 'Removed nobody yet' }),
    })
    expect(done.status).toBe(200)
    const after = /** @type {any} */ (await done.json())
    expect(after.lastReview).toMatchObject({
      by: 'boss@example.com',
      notes: 'Removed nobody yet',
      staffCount: 2,
    })
    expect(new Date(after.dueAt).getTime()).toBeGreaterThan(Date.now() + 89 * 86_400_000)
  })

  it('lets only admins record a review', async () => {
    const test = await setup()
    const viewer = await test.signIn('viewer@example.com', { role: 'viewer' })
    await test.usePasskey('viewer@example.com')
    const response = await test.request('/api/admin/access-review', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: viewer },
      body: '{}',
    })
    expect(response.status).toBe(403)
  })
})
