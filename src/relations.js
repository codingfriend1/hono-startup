/// <reference path="./register.d.ts" />
/**
 * How the tables connect, for Drizzle's relational queries (`c.var.db.query`):
 * https://orm.drizzle.team/docs/relations-v2. Add a table's relations here when a query
 * needs to load it `with` another.
 */
import { defineRelations } from 'drizzle-orm'
import { passkey, session, user } from './db.js'
import { auditLog } from './audit/audit-log.table.js'
import { note } from './notes/note.table.js'

export const relations = defineRelations({ user, session, passkey, auditLog, note }, (r) => ({
  user: {
    sessions: r.many.session({ from: r.user.id, to: r.session.userId }),
    passkeys: r.many.passkey({ from: r.user.id, to: r.passkey.userId }),
    notes: r.many.note({ from: r.user.id, to: r.note.userId }),
  },
  // The audit log has no foreign keys, so its rows outlive deleted accounts; these
  // relations are for reading only, and come back null once the account is gone.
  auditLog: {
    actor: r.one.user({ from: r.auditLog.actorId, to: r.user.id, alias: 'actor' }),
    target: r.one.user({ from: r.auditLog.targetId, to: r.user.id, alias: 'target' }),
  },
}))
