import { table, id, text, integer, json, timestamp, index } from '../db.js'

/**
 * Who did what, and when: sign-ins, admin actions, changes to data, and denied requests.
 * Rows aren't tied to users by a foreign key, so the trail outlives deleted accounts.
 * The daily cleanup in src/retention deletes rows older than AUDIT_LOG_DAYS.
 */
export const auditLog = table(
  'audit_log',
  {
    id: id(),
    // Such as `auth /sign-in/email-otp`, `auth /admin/ban-user`, or `POST /notes`.
    action: text().notNull(),
    // `success`, `failure` (such as a wrong code), or `denied` (401 or 403).
    outcome: text().notNull(),
    status: integer(),
    // The signed-in user, when there is one.
    actorId: text(),
    // The admin behind an impersonated session.
    impersonatorId: text(),
    // The user an admin action was about.
    targetId: text(),
    method: text().notNull(),
    path: text().notNull(),
    ip: text(),
    userAgent: text(),
    requestId: text(),
    // The email a request was for, lowercased, such as a sign-in attempt's. Set from
    // `details.email`, so attempts on an account can be found when nobody was signed in.
    email: text(),
    // Safe, non-secret request fields, such as the email a sign-in was for.
    details: json(),
    createdAt: timestamp()
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [
    index('audit_log_actor_id_idx').on(t.actorId, t.id),
    index('audit_log_target_id_idx').on(t.targetId, t.id),
    index('audit_log_created_at_idx').on(t.createdAt),
    index('audit_log_email_idx').on(t.email, t.id),
  ],
)
