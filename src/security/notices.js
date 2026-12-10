/**
 * Security emails to people about their own accounts, and alerts to the security contact,
 * for changes made through Better Auth. src/auth.js runs `rememberBefore` in `hooks.before`
 * and `notifyAfter` in `hooks.after`.
 *
 * People get an email when:
 * - their account signs in from a browser and system it hasn't used in `DEVICE_DAYS` days
 * - a passkey is added or removed
 * - their email address changes (sent to the old address)
 * - email sign-in is turned on or off, by them or by staff
 * - they get or lose a staff role
 *
 * An email that fails to send is logged and doesn't fail the request.
 */
import { and, eq, gte, inArray, ne, or, isNull } from 'drizzle-orm'
import { serializeError } from '@codingfriend1/hono-kit'
import { auditLog } from '../audit/audit-log.table.js'
import { authOutcome } from '../audit/audit.js'
import { user } from '../db.js'
import { grantsStaff } from '../admin/roles.js'
import * as emails from '../emails.js'
import {
  SIGN_IN_ACTIONS,
  checkBulkDeletes,
  checkFailedSignIns,
  fromRequest,
  raiseAlert,
} from './alerts.js'

/** How far back a browser and system count as known. */
export const DEVICE_DAYS = 90

/**
 * "Chrome on macOS", from a user agent. Versions are left out, so updates don't count as a
 * new device.
 *
 * @param {string | null | undefined} userAgent
 */
export function deviceName(userAgent) {
  const ua = userAgent ?? ''
  /** @param {[RegExp, string][]} names */
  const first = (names) => names.find(([pattern]) => pattern.test(ua))?.[1] ?? null
  const browser = first([
    [/Edg(e|A|iOS)?\//, 'Edge'],
    [/OPR\/|Opera/, 'Opera'],
    [/Firefox\/|FxiOS/, 'Firefox'],
    [/Chrome\/|CriOS/, 'Chrome'],
    [/Safari\//, 'Safari'],
  ])
  const system = first([
    [/iPhone|iPad|iPod/, 'iOS'],
    [/Android/, 'Android'],
    [/Windows/, 'Windows'],
    [/Mac OS X|Macintosh/, 'macOS'],
    [/CrOS/, 'ChromeOS'],
    [/Linux/, 'Linux'],
  ])
  if (browser && system) return `${browser} on ${system}`
  return browser ?? system ?? (ua ? ua.slice(0, 60) : 'an unknown device')
}

/**
 * Whether this sign-in came from a browser and system the account hasn't signed in from in
 * the last `DEVICE_DAYS` days. A first sign-in doesn't count: there's nothing to compare.
 *
 * @param {any} db
 * @param {{ userId: string, userAgent: string | null, requestId: string | null }} signIn
 */
export async function isNewDevice(db, { userId, userAgent, requestId }) {
  const since = new Date(Date.now() - DEVICE_DAYS * 24 * 60 * 60_000)
  const earlier = await db
    .select({ userAgent: auditLog.userAgent })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.actorId, userId),
        inArray(auditLog.action, SIGN_IN_ACTIONS),
        eq(auditLog.outcome, 'success'),
        gte(auditLog.createdAt, since),
        requestId ? or(ne(auditLog.requestId, requestId), isNull(auditLog.requestId)) : undefined,
      ),
    )
    .limit(200)
  if (!earlier.length) return false
  const device = deviceName(userAgent)
  return !earlier.some(
    (/** @type {{ userAgent: string | null }} */ row) => deviceName(row.userAgent) === device,
  )
}

/** @typedef {{ id: string, email: string, role?: string | null, emailSignInEnabled?: boolean | null }} UserRow */

/** State from before a change, by request. */
const before = new WeakMap()

/** @param {any} db @param {string | undefined} id @returns {Promise<UserRow | undefined>} */
const findUser = async (db, id) =>
  id ? (await db.select().from(user).where(eq(user.id, id)).limit(1))[0] : undefined

/**
 * Remembers what a change is about to replace, such as the old email address, so the
 * email afterwards can go to the right place. Run it in `hooks.before`.
 *
 * @param {import('hono').Context} c
 * @param {{ path: string, body?: any, context: any }} ctx
 * @param {UserRow | null} current The signed-in user, when there is one.
 */
export async function rememberBefore(c, ctx, current) {
  if (ctx.path === '/email-otp/change-email' && current) {
    before.set(c, { ...current })
  }
  if (ctx.path === '/admin/update-user' || ctx.path === '/admin/set-role') {
    const target = await findUser(c.var.db, ctx.body?.userId)
    if (target) before.set(c, target)
  }
}

/**
 * Sends the emails and alerts that a Better Auth endpoint's result calls for. Run it in
 * `hooks.after`, after the audit log entry is written.
 *
 * @param {import('hono').Context} c
 * @param {{ path: string, body?: any, context: any }} ctx
 * @param {{ send: (to: string, message: { subject: string, text: string, replyTo?: string }) => Promise<unknown>, appName: string, supportEmail: string }} mail
 */
export async function notifyAfter(c, ctx, { send, appName, supportEmail }) {
  const { failed } = authOutcome(ctx)
  /** @type {{ user: UserRow & { id: string } } | null} */
  const session = ctx.context.newSession ?? ctx.context.session ?? null
  const alerts = fromRequest(c)
  /** @param {string} to @param {{ subject: string, text: string, replyTo?: string }} message */
  const tell = async (to, message) => {
    try {
      await send(to, message)
    } catch (error) {
      c.var.logger?.error('security email failed', {
        subject: message.subject,
        ...serializeError(error),
      })
    }
  }

  if (SIGN_IN_ACTIONS.includes(`auth ${ctx.path}`)) {
    if (failed) return checkFailedSignIns(alerts)
    const signedIn = ctx.context.newSession?.user
    if (!signedIn) return
    const userAgent = c.req.header('user-agent') ?? null
    const fresh = await isNewDevice(c.var.db, {
      userId: signedIn.id,
      userAgent,
      requestId: c.var.requestId ?? null,
    })
    if (fresh) {
      await tell(
        signedIn.email,
        emails.newDeviceSignIn({
          appName,
          device: deviceName(userAgent),
          ip: c.req.header('cf-connecting-ip') ?? null,
          when: new Date(),
        }),
      )
    }
    return
  }
  if (failed) return

  const previous = /** @type {UserRow | undefined} */ (before.get(c))
  switch (ctx.path) {
    case '/passkey/verify-registration':
      if (session) await tell(session.user.email, emails.passkeyAdded({ appName }))
      return
    case '/passkey/delete-passkey':
      if (session) await tell(session.user.email, emails.passkeyRemoved({ appName }))
      return
    case '/email-otp/change-email': {
      const changed = await findUser(c.var.db, previous?.id)
      if (previous && changed && changed.email !== previous.email) {
        await tell(previous.email, {
          ...emails.emailChanged({
            appName,
            newEmail: changed.email,
            supportEmail,
            byStaff: false,
          }),
          replyTo: supportEmail,
        })
      }
      return
    }
    case '/update-user':
      if (session && typeof ctx.body?.emailSignInEnabled === 'boolean') {
        await tell(
          session.user.email,
          emails.emailSignInChanged({
            appName,
            enabled: ctx.body.emailSignInEnabled,
            byStaff: false,
          }),
        )
      }
      return
    case '/admin/update-user':
    case '/admin/set-role': {
      if (!previous) return
      const changed = await findUser(c.var.db, previous.id)
      if (!changed) return
      const staff = session?.user
      if (changed.email !== previous.email) {
        await tell(previous.email, {
          ...emails.emailChanged({ appName, newEmail: changed.email, supportEmail, byStaff: true }),
          replyTo: supportEmail,
        })
      }
      if (changed.emailSignInEnabled !== previous.emailSignInEnabled) {
        const enabled = changed.emailSignInEnabled !== false
        await tell(changed.email, emails.emailSignInChanged({ appName, enabled, byStaff: true }))
        if (enabled) {
          await raiseAlert(alerts, {
            kind: 'recovery-granted',
            actorId: staff?.id ?? null,
            targetId: changed.id,
            title: `Email sign-in turned back on for ${changed.email}`,
            lines: [
              `${staff?.email ?? 'A staff member'} turned email sign-in back on for ${changed.email}.`,
              'This is how a person who lost their passkeys gets back in, so it should match a recovery request that was checked.',
            ],
          })
        }
      }
      if ((changed.role ?? 'user') !== (previous.role ?? 'user')) {
        await roleChanged(alerts, tell, appName, staff, previous, changed)
      }
      return
    }
    case '/admin/remove-user':
      if (session) {
        await checkBulkDeletes(alerts, { actorId: session.user.id, actorEmail: session.user.email })
      }
      return
  }
}

/**
 * Tells the person when they get or lose a staff role, and alerts on new staff.
 *
 * @param {import('./alerts.js').AlertSource} alerts
 * @param {(to: string, message: { subject: string, text: string }) => Promise<void>} tell
 * @param {string} appName
 * @param {UserRow | undefined} staff Who made the change.
 * @param {UserRow} previous
 * @param {UserRow} changed
 */
async function roleChanged(alerts, tell, appName, staff, previous, changed) {
  const role = changed.role ?? 'user'
  if (!grantsStaff(role) && !grantsStaff(previous.role)) return
  await tell(changed.email, emails.staffRoleChanged({ appName, role }))
  if (grantsStaff(role)) await newStaffAlert(alerts, changed, staff, previous.role ?? 'user')
}

/**
 * Alerts the security contact that someone got a staff role.
 *
 * @param {import('./alerts.js').AlertSource} alerts
 * @param {UserRow} person
 * @param {UserRow | null | undefined} by Who gave it; none for a new account.
 * @param {string | null} [was] Their role before, if they had an account.
 */
export async function newStaffAlert(alerts, person, by, was = null) {
  await raiseAlert(alerts, {
    kind: 'new-staff',
    actorId: by?.id ?? null,
    targetId: person.id,
    title: `${person.email} now has the ${person.role} role`,
    lines: [
      by
        ? `${by.email} changed ${person.email}'s role from "${was ?? 'user'}" to "${person.role}".`
        : `${person.email}'s account was created with the "${person.role}" role (from ADMIN_EMAILS, or by an admin).`,
      'If this was not expected, change their role back and sign them out everywhere.',
    ],
  })
}
