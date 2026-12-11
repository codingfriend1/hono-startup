/**
 * A copy of everything this app stores about one person, for access requests: their
 * account, passkeys (without key material), sessions (without tokens), notes, and the audit
 * log entries about them. When you add a table that holds someone's data, add it here too.
 */
import { asc, eq, or } from 'drizzle-orm'
import { passkey, session, user } from '../db.js'
import { note } from '../notes/note.table.js'
import { auditLog } from '../audit/audit-log.table.js'

/** @param {Date | null | undefined} date */
const iso = (date) => (date ? date.toISOString() : null)

/**
 * @param {any} db
 * @param {string} userId
 * @returns {Promise<Record<string, unknown> | null>} Null when there is no such user.
 */
export async function exportUserData(db, userId) {
  const [person] = await db.select().from(user).where(eq(user.id, userId)).limit(1)
  if (!person) return null
  const [passkeys, sessions, notes, activity] = await Promise.all([
    db.select().from(passkey).where(eq(passkey.userId, userId)),
    db.select().from(session).where(eq(session.userId, userId)),
    db.select().from(note).where(eq(note.userId, userId)).orderBy(asc(note.id)),
    db
      .select()
      .from(auditLog)
      .where(or(eq(auditLog.actorId, userId), eq(auditLog.targetId, userId)))
      .orderBy(asc(auditLog.id)),
  ])
  return {
    exportedAt: new Date().toISOString(),
    account: {
      id: person.id,
      name: person.name,
      email: person.email,
      emailVerified: Boolean(person.emailVerified),
      image: person.image,
      role: person.role,
      banned: Boolean(person.banned),
      banReason: person.banReason,
      banExpires: iso(person.banExpires),
      emailSignInEnabled: person.emailSignInEnabled !== false,
      createdAt: iso(person.createdAt),
      updatedAt: iso(person.updatedAt),
    },
    passkeys: passkeys.map((/** @type {any} */ p) => ({
      id: p.id,
      name: p.name,
      deviceType: p.deviceType,
      backedUp: Boolean(p.backedUp),
      createdAt: iso(p.createdAt),
    })),
    sessions: sessions.map((/** @type {any} */ s) => ({
      id: s.id,
      signInMethod: s.signInMethod,
      ipAddress: s.ipAddress,
      userAgent: s.userAgent,
      createdAt: iso(s.createdAt),
      lastActiveAt: iso(s.updatedAt),
      expiresAt: iso(s.expiresAt),
    })),
    notes: notes.map((/** @type {any} */ n) => ({
      id: n.id,
      title: n.title,
      body: n.body,
      createdAt: iso(n.createdAt),
      updatedAt: iso(n.updatedAt),
    })),
    activity: activity.map((/** @type {any} */ a) => ({
      action: a.action,
      outcome: a.outcome,
      ip: a.ip,
      userAgent: a.userAgent,
      details: a.details,
      createdAt: iso(a.createdAt),
    })),
  }
}
