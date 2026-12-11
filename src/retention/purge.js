/**
 * Data disposal for the Safeguards Rule (16 CFR 314.4(c)(6)): deletes what no longer has a
 * use. Runs daily from the cron trigger in wrangler.jsonc, through src/jobs/daily.js.
 * Deleted accounts are removed right away, with their notes, sessions, and passkeys (see
 * `user.deleteUser` in src/auth.js).
 *
 * D1 Time Travel keeps a restorable history of the database for 30 days, so deleted rows
 * are fully gone 30 days after this runs.
 */
import { lt } from 'drizzle-orm'
import { rateLimit, session, verification } from '../db.js'
import { auditLog } from '../audit/audit-log.table.js'

const DAY = 24 * 60 * 60 * 1000

/**
 * Deletes expired sessions, expired codes and links (the verification table), rate-limit
 * counters unused for a day, and audit log rows older than `auditLogDays`.
 *
 * @param {any} db Drizzle database.
 * @param {{ now?: Date, auditLogDays?: number }} [options]
 * @returns {Promise<Record<string, number>>} How many rows each table lost.
 */
export async function purgeExpired(db, { now = new Date(), auditLogDays = 365 } = {}) {
  const sessions = await db
    .delete(session)
    .where(lt(session.expiresAt, now))
    .returning({ id: session.id })
  const verifications = await db
    .delete(verification)
    .where(lt(verification.expiresAt, now))
    .returning({ id: verification.id })
  const rateLimits = await db
    .delete(rateLimit)
    .where(lt(rateLimit.lastRequest, now.getTime() - DAY))
    .returning({ id: rateLimit.id })
  const auditEntries = await db
    .delete(auditLog)
    .where(lt(auditLog.createdAt, new Date(now.getTime() - auditLogDays * DAY)))
    .returning({ id: auditLog.id })
  return {
    sessions: sessions.length,
    verifications: verifications.length,
    rateLimits: rateLimits.length,
    auditEntries: auditEntries.length,
  }
}
