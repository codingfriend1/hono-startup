/**
 * Periodic access review, for the Safeguards Rule's access controls (16 CFR 314.4(c)(1)):
 * every `REVIEW_DAYS` days an admin looks over who has staff access and removes anyone who
 * no longer needs it, then records that the review happened. Staff who haven't signed in for
 * `STALE_DAYS` days are flagged. The daily job emails the security contact, once a week at
 * most, while a review is overdue or anyone is stale.
 */
import { and, desc, eq, sql } from 'drizzle-orm'
import { passkey, session, user } from '../db.js'
import { auditLog } from '../audit/audit-log.table.js'
import { STAFF_ROLES, withRole } from './roles.js'
import { SIGN_IN_ACTIONS } from '../audit/audit.js'
import { raiseAlert } from '../security/alerts.js'
import { DAY } from '../time.js'

export const REVIEW_DAYS = 90
export const STALE_DAYS = 90
export const REVIEW_ACTION = 'access review'

/** @param {Date | number | null | undefined} date */
const iso = (date) => (date == null ? null : new Date(date).toISOString())

/**
 * @typedef {object} StaffMember
 * @property {string} id
 * @property {string} name
 * @property {string} email
 * @property {string} role
 * @property {boolean} banned
 * @property {number} passkeys
 * @property {string | null} createdAt
 * @property {string | null} lastSignInAt
 * @property {string | null} lastActiveAt
 * @property {boolean} stale
 */

/**
 * Everyone with a staff role, with when they last signed in.
 *
 * @param {any} db
 * @param {{ now?: Date }} [options]
 * @returns {Promise<StaffMember[]>}
 */
export async function listStaff(db, { now = new Date() } = {}) {
  const lastSignIn = sql`(select max(${auditLog.createdAt}) from ${auditLog}
    where ${auditLog.actorId} = ${user.id} and ${auditLog.outcome} = 'success'
    and ${auditLog.action} in (${sql.join(
      SIGN_IN_ACTIONS.map((action) => sql`${action}`),
      sql`, `,
    )}))`.mapWith(Number)
  const lastActive =
    sql`(select max(${session.updatedAt}) from ${session} where ${session.userId} = ${user.id})`.mapWith(
      Number,
    )
  const passkeys =
    sql`(select count(*) from ${passkey} where ${passkey.userId} = ${user.id})`.mapWith(Number)
  const rows = await db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      banned: user.banned,
      createdAt: user.createdAt,
      lastSignInAt: lastSignIn,
      lastActiveAt: lastActive,
      passkeys,
    })
    .from(user)
    .where(withRole(STAFF_ROLES))
    .orderBy(user.email)
  const cutoff = now.getTime() - STALE_DAYS * DAY
  return rows.map((/** @type {any} */ row) => {
    const seen = Math.max(row.lastSignInAt || 0, row.lastActiveAt || 0) || null
    return {
      id: row.id,
      name: row.name,
      email: row.email,
      role: row.role,
      banned: Boolean(row.banned),
      passkeys: Number(row.passkeys ?? 0),
      createdAt: iso(row.createdAt),
      lastSignInAt: iso(row.lastSignInAt || null),
      lastActiveAt: iso(row.lastActiveAt || null),
      // Not seen in STALE_DAYS, counting from when the account was made if never seen.
      stale: (seen ?? row.createdAt.getTime()) < cutoff,
    }
  })
}

/**
 * The most recent completed review, or null.
 *
 * @param {any} db
 */
export async function lastReview(db) {
  const [row] = await db
    .select({
      createdAt: auditLog.createdAt,
      actorId: auditLog.actorId,
      details: auditLog.details,
      email: user.email,
    })
    .from(auditLog)
    .leftJoin(user, eq(user.id, auditLog.actorId))
    .where(and(eq(auditLog.action, REVIEW_ACTION), eq(auditLog.outcome, 'success')))
    .orderBy(desc(auditLog.createdAt))
    .limit(1)
  if (!row) return null
  const details = /** @type {{ notes?: string, staff?: unknown[] } | null} */ (row.details)
  return {
    at: row.createdAt.toISOString(),
    by: row.email ?? null,
    notes: details?.notes ?? null,
    staffCount: Array.isArray(details?.staff) ? details.staff.length : null,
  }
}

/**
 * When the next review is due: `REVIEW_DAYS` after the last one, or now if there's never
 * been one.
 *
 * @param {{ at: string } | null} last
 */
export const reviewDueAt = (last) =>
  last ? new Date(new Date(last.at).getTime() + REVIEW_DAYS * DAY).toISOString() : null

/**
 * From the daily job: emails the security contact when a review is overdue or someone with
 * staff access hasn't signed in for a long time. At most once a week.
 *
 * @param {import('../security/alerts.js').AlertSource} from
 * @param {{ now?: Date }} [options]
 * @returns {Promise<{ stale: number, overdue: boolean, alerted: boolean }>}
 */
export async function remindAccessReview(from, { now = new Date() } = {}) {
  const staff = await listStaff(from.db, { now })
  if (!staff.length) return { stale: 0, overdue: false, alerted: false }
  const last = await lastReview(from.db)
  const due = reviewDueAt(last)
  const overdue = !due || new Date(due) <= now
  const stale = staff.filter((person) => person.stale)
  if (!overdue && !stale.length) return { stale: 0, overdue, alerted: false }
  const alerted = await raiseAlert(from, {
    kind: 'access-review',
    key: 'due',
    quietMinutes: 7 * 24 * 60,
    title: overdue ? 'Staff access review is due' : `${stale.length} staff accounts look unused`,
    lines: [
      overdue
        ? last
          ? `The last staff access review was on ${last.at.slice(0, 10)}. Reviews are due every ${REVIEW_DAYS} days.`
          : 'No staff access review has been recorded yet.'
        : `The last access review was on ${last?.at.slice(0, 10)}.`,
      ...stale.map(
        (person) =>
          `${person.email} (${person.role}) hasn't signed in for over ${STALE_DAYS} days.`,
      ),
      'Open Access review in the admin panel, remove access nobody needs, then mark the review done.',
    ],
  })
  return { stale: stale.length, overdue, alerted }
}
