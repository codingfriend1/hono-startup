/**
 * Security alerts: emails to the people in SECURITY_EMAIL when something needs a look, for
 * the Safeguards Rule's monitoring (16 CFR 314.4(c)(8)) and incident response (314.4(h)).
 *
 * | Alert              | When                                                             |
 * | ------------------ | ---------------------------------------------------------------- |
 * | failed-sign-ins    | `FAILED_SIGN_INS` failed sign-ins within `SPIKE_MINUTES`         |
 * | new-staff          | someone gets a staff role (viewer, support, or admin)            |
 * | bulk-delete        | one person deletes `BULK_DELETES` accounts within an hour        |
 * | recovery-request   | an account recovery email goes out (email sign-in was off)       |
 * | recovery-granted   | staff turn email sign-in back on for someone                     |
 * | access-review      | stale staff or an overdue access review (weekly, from the cron)  |
 *
 * Each alert is also recorded in the audit log as `alert <kind>`, so it's on record even when
 * SECURITY_EMAIL isn't set, and so repeats can be held back: alerts with a `key` are sent at
 * most once per `ALERT_QUIET_MINUTES` for the same key.
 */
import { and, count, eq, gte, inArray, like, sql } from 'drizzle-orm'
import { serializeError } from '@codingfriend1/hono-kit'
import { auditLog } from '../audit/audit-log.table.js'
import { recordAudit } from '../audit/audit.js'
import * as emails from '../emails.js'
import { mailer } from '../mail.js'

export const FAILED_SIGN_INS = 20
export const SPIKE_MINUTES = 15
export const BULK_DELETES = 5
export const ALERT_QUIET_MINUTES = 60

/** Audit actions that are sign-in attempts. */
export const SIGN_IN_ACTIONS = [
  'auth /sign-in/email-otp',
  'auth /passkey/verify-authentication',
  'auth /magic-link/verify',
]

/** @typedef {ReturnType<typeof import('@codingfriend1/hono-kit').createLogger>} Logger */

/**
 * @typedef {object} Alert
 * @property {string} kind Such as `new-staff`.
 * @property {string} title The email's subject, after the app name.
 * @property {string[]} lines What happened, one fact per line.
 * @property {string} [key] Alerts with the same kind and key are sent once per quiet period.
 * @property {number} [quietMinutes] The quiet period. Defaults to `ALERT_QUIET_MINUTES`.
 * @property {string | null} [actorId]
 * @property {string | null} [targetId]
 */

/**
 * @typedef {object} AlertSource Where the alert came from, for the audit log.
 * @property {any} db
 * @property {Record<string, any>} env
 * @property {Logger} [logger]
 * @property {{ method: string, path: string, ip?: string | null, userAgent?: string | null, requestId?: string | null }} source
 */

/** @param {number} minutes */
const minutesAgo = (minutes) => new Date(Date.now() - minutes * 60_000)

/**
 * Whether an alert with this kind and key went out within the quiet period.
 *
 * @param {any} db
 * @param {string} kind
 * @param {string} key
 * @param {number} [quietMinutes]
 */
async function sentRecently(db, kind, key, quietMinutes = ALERT_QUIET_MINUTES) {
  const [{ n }] = await db
    .select({ n: count() })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.action, `alert ${kind}`),
        gte(auditLog.createdAt, minutesAgo(quietMinutes)),
        sql`cast(${auditLog.details} as text) like ${`%"key":${JSON.stringify(key)}%`}`,
      ),
    )
  return n > 0
}

/**
 * Records an alert and emails it to SECURITY_EMAIL. Never throws: an alert that fails to
 * send is logged as an error, and the request that caused it still succeeds.
 *
 * @param {AlertSource} from
 * @param {Alert} alert
 * @returns {Promise<boolean>} Whether the alert went out (false when held back as a repeat).
 */
export async function raiseAlert({ db, env, logger, source }, alert) {
  try {
    if (alert.key && (await sentRecently(db, alert.kind, alert.key, alert.quietMinutes))) {
      return false
    }
    const mail = mailer(env)
    await recordAudit(
      db,
      logger,
      {
        action: `alert ${alert.kind}`,
        outcome: 'success',
        actorId: alert.actorId ?? null,
        targetId: alert.targetId ?? null,
        details: {
          ...(alert.key ? { key: alert.key } : {}),
          title: alert.title,
          sentTo: mail.securityContacts.length,
        },
        important: true,
      },
      source,
    )
    if (!mail.securityContacts.length) {
      logger?.warn('security alert not emailed: SECURITY_EMAIL is not set', { kind: alert.kind })
      return true
    }
    const message = emails.securityAlert({
      appName: mail.appName,
      title: alert.title,
      lines: alert.lines,
    })
    await Promise.all(mail.securityContacts.map((to) => mail.send(to, message)))
    return true
  } catch (error) {
    logger?.error('security alert failed', { kind: alert.kind, ...serializeError(error) })
    return false
  }
}

/**
 * The alert source for a request.
 *
 * @param {import('hono').Context} c
 * @returns {AlertSource}
 */
export const fromRequest = (c) => ({
  db: c.var.db,
  env: c.env,
  logger: c.var.logger,
  source: {
    method: c.req.method,
    path: c.req.path,
    ip: c.req.header('cf-connecting-ip') ?? null,
    userAgent: c.req.header('user-agent') ?? null,
    requestId: c.var.requestId ?? null,
  },
})

/**
 * After a failed sign-in: alerts when failures across all accounts pass the spike threshold.
 * A spike usually means password-spraying or someone guessing codes.
 *
 * @param {AlertSource} from
 */
export async function checkFailedSignIns(from) {
  const [{ n }] = await from.db
    .select({ n: count() })
    .from(auditLog)
    .where(
      and(
        inArray(auditLog.action, SIGN_IN_ACTIONS),
        inArray(auditLog.outcome, ['failure', 'denied']),
        gte(auditLog.createdAt, minutesAgo(SPIKE_MINUTES)),
      ),
    )
  if (n < FAILED_SIGN_INS) return
  await raiseAlert(from, {
    kind: 'failed-sign-ins',
    key: 'all',
    title: `${n} failed sign-ins in ${SPIKE_MINUTES} minutes`,
    lines: [
      `There were ${n} failed sign-in attempts in the last ${SPIKE_MINUTES} minutes (the alert threshold is ${FAILED_SIGN_INS}).`,
      'Filter the audit log by "Sign-ins" and "Failed" to see which emails and IP addresses they came from.',
      'Sign-in rate limits and Turnstile slow attackers down; ban an account or block an IP in Cloudflare if needed.',
    ],
  })
}

/**
 * After an account deletion: alerts when one person has deleted many accounts in the last
 * hour, which could be a mistake, a script, or a stolen admin session.
 *
 * @param {AlertSource} from
 * @param {{ actorId: string, actorEmail: string }} who
 */
export async function checkBulkDeletes(from, { actorId, actorEmail }) {
  const [{ n }] = await from.db
    .select({ n: count() })
    .from(auditLog)
    .where(
      and(
        like(auditLog.action, 'auth /admin/remove-user'),
        eq(auditLog.outcome, 'success'),
        eq(auditLog.actorId, actorId),
        gte(auditLog.createdAt, minutesAgo(60)),
      ),
    )
  if (n < BULK_DELETES) return
  await raiseAlert(from, {
    kind: 'bulk-delete',
    key: actorId,
    actorId,
    title: `${actorEmail} deleted ${n} accounts in an hour`,
    lines: [
      `${actorEmail} has deleted ${n} accounts in the last hour (the alert threshold is ${BULK_DELETES}).`,
      'If this was not planned, take away their staff role and sign them out everywhere. Deleted accounts can be restored with D1 Time Travel (see docs/operations.md).',
    ],
  })
}
