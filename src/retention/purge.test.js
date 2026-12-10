import { describe, expect, it } from 'vitest'
import { sql } from 'drizzle-orm'
import { setup } from '../../test/setup.js'
import { rateLimit, session, verification } from '../db.js'
import { auditLog } from '../audit/audit-log.table.js'
import { purgeExpired } from './purge.js'

const DAY = 24 * 60 * 60 * 1000

describe('purgeExpired', () => {
  it('deletes only what has expired', async () => {
    const { signIn, db } = await setup()
    await signIn('a@example.com')
    await signIn('b@example.com')
    const now = new Date()
    const old = new Date(now.getTime() - 2 * DAY)

    // Expire one of everything.
    const [first] = await db.select().from(session).limit(1)
    await db.run(sql`update session set expires_at = ${old.getTime()} where id = ${first.id}`)
    await db.insert(verification).values([
      { identifier: 'old', value: 'x', expiresAt: old },
      { identifier: 'live', value: 'x', expiresAt: new Date(now.getTime() + DAY) },
    ])
    await db.insert(rateLimit).values([
      { key: 'old', count: 1, lastRequest: old.getTime() },
      { key: 'live', count: 1, lastRequest: now.getTime() },
    ])
    const [entry] = await db.select().from(auditLog).limit(1)
    await db.run(
      sql`update audit_log set created_at = ${now.getTime() - 400 * DAY} where id = ${entry.id}`,
    )

    const deleted = await purgeExpired(db, { now, auditLogDays: 365 })
    expect(deleted).toEqual({ sessions: 1, verifications: 1, rateLimits: 1, auditEntries: 1 })
    expect(await db.select().from(session)).toHaveLength(1)
    expect((await db.select().from(rateLimit)).map((/** @type {any} */ r) => r.key)).toEqual([
      'live',
    ])
  })
})
