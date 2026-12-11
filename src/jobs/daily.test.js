import { describe, expect, it } from 'vitest'
import { sql } from 'drizzle-orm'
import { setup } from '../../test/setup.js'
import { archiveAuditLog, archiveKey } from '../audit/archive.js'
import { runDailySteps } from './daily.js'

const DAY = 24 * 60 * 60_000

/** An in-memory stand-in for an R2 bucket. */
function fakeBucket() {
  /** @type {Map<string, { value: string, customMetadata?: Record<string, string> }>} */
  const objects = new Map()
  return {
    objects,
    head: async (/** @type {string} */ key) => objects.get(key) ?? null,
    put: async (
      /** @type {string} */ key,
      /** @type {string} */ value,
      /** @type {{ customMetadata?: Record<string, string> }} */ options,
    ) => {
      if (objects.has(key)) throw new Error('locked') // as a bucket lock would
      objects.set(key, { value, customMetadata: options.customMetadata })
    },
  }
}

/** @param {any} db @param {Date} at @param {string} action */
const entryAt = (db, at, action) =>
  db.run(sql`insert into audit_log (id, action, outcome, method, path, created_at)
    values (${crypto.randomUUID()}, ${action}, 'success', 'GET', '/', ${at.getTime()})`)

describe('audit archive', () => {
  it('writes each finished day once, chained by hash', async () => {
    const { db } = await setup()
    const now = new Date('2026-12-10T03:17:00Z')
    await entryAt(db, new Date('2026-12-08T10:00:00Z'), 'first')
    await entryAt(db, new Date('2026-12-09T23:59:00Z'), 'second')
    await entryAt(db, new Date('2026-12-10T01:00:00Z'), 'today, not finished')
    const bucket = fakeBucket()

    const first = await archiveAuditLog(db, bucket, { now })
    expect(first.days).toHaveLength(7)
    expect(first.entries).toBe(2)
    const day9 = bucket.objects.get(archiveKey(new Date('2026-12-09T00:00:00Z')))
    expect(day9?.value).toContain('"action":"second"')
    const day8 = bucket.objects.get('audit-log/2026/12/08.ndjson')
    expect(day9?.customMetadata?.previousSha256).toBe(day8?.customMetadata?.sha256)

    // The next run only adds the day that has finished since.
    const second = await archiveAuditLog(db, bucket, { now: new Date(now.getTime() + DAY) })
    expect(second.days).toEqual(['2026-12-10'])
    expect(bucket.objects.get('audit-log/2026/12/10.ndjson')?.value).toContain('today')
  })
})

describe('daily job', () => {
  it('archives, purges, and records the run', async () => {
    const { db, env } = await setup()
    const bucket = fakeBucket()
    const { errors } = await runDailySteps(db, { ...env, AUDIT_ARCHIVE: bucket })
    expect(errors).toEqual({})
    expect(bucket.objects.size).toBe(7)
    const [run] = await db.all(sql`select action, outcome, method, details from audit_log`)
    expect(run).toMatchObject({ action: 'cron daily', outcome: 'success', method: 'CRON' })
    expect(JSON.parse(/** @type {any} */ (run).details)).toMatchObject({
      purge: { sessions: 0 },
      archive: { entries: 0 },
    })
  })

  it('keeps going when a step fails, and records the failure', async () => {
    const { db, env } = await setup()
    const broken = {
      head: async () => Promise.reject(new Error('R2 is down')),
      put: async () => {},
    }
    const { errors, results } = await runDailySteps(db, { ...env, AUDIT_ARCHIVE: broken })
    expect(errors).toEqual({ archive: 'R2 is down' })
    expect(results.purge).toBeDefined()
    const [run] = await db.all(sql`select outcome from audit_log where action = 'cron daily'`)
    expect(run).toEqual({ outcome: 'failure' })
  })

  it('reminds the security contact about access reviews once a week', async () => {
    const test = await setup({ SECURITY_EMAIL: 'security@example.com' })
    await test.signInAdmin('boss@example.com')
    const reminders = () => test.emails.filter((e) => e.to === 'security@example.com')
    await runDailySteps(test.db, test.env)
    await runDailySteps(test.db, test.env)
    expect(reminders().map((e) => e.subject)).toEqual([
      '[Test App security] Staff access review is due',
    ])
  })
})
