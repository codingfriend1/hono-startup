/**
 * Read-only views for the admin panel: users with their sign-in details, one user in full,
 * and counts for the overview. Changes go through Better Auth's admin endpoints
 * (`/api/auth/admin/*`), which check permissions, need sudo mode, and are audited.
 */
import { createRoute, z } from '@hono/zod-openapi'
import {
  and,
  asc,
  count,
  desc,
  eq,
  getColumns,
  gt,
  gte,
  inArray,
  isNull,
  like,
  or,
  sql,
} from 'drizzle-orm'
import { createSchemaFactory } from 'drizzle-orm/zod'
import { createRouter, problems } from '@codingfriend1/hono-kit'
import { contains, passkey, session, user } from '../db.js'
import { auditLog } from '../audit/audit-log.table.js'
import { SIGN_IN_ACTIONS } from '../audit/audit.js'
import { DAY, ago } from '../time.js'
import { SUDO_MINUTES, requireStaff } from './policy.js'
import { STAFF_ROLES, can, withRole } from './roles.js'
import { exportUserData } from '../account/export.js'
import { DataExport } from '../account/account.routes.js'
import { mailer } from '../mail.js'
import * as emails from '../emails.js'
import { fromRequest, raiseAlert } from '../security/alerts.js'

// Schemas come from the tables, as in Drizzle's docs: pick the columns, then swap dates
// for the ISO strings the JSON carries.
const { createSelectSchema } = createSchemaFactory({ zodInstance: z })

const UserSummary = createSelectSchema(user, {
  banned: z.boolean().openapi({ description: 'Banned now. An expired ban counts as not banned.' }),
  banExpires: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
})
  .pick({
    id: true,
    name: true,
    email: true,
    emailVerified: true,
    role: true,
    banned: true,
    banReason: true,
    banExpires: true,
    emailSignInEnabled: true,
    createdAt: true,
  })
  .extend({
    passkeys: z.number(),
    lastActiveAt: z.iso.datetime().nullable().openapi({ description: 'Latest session activity' }),
  })
  .openapi('UserSummary')

const UserDetail = UserSummary.extend({
  signIns: z.object({
    lastAt: z.iso.datetime().nullable().openapi({ description: 'Latest successful sign-in' }),
    last30Days: z.number(),
    failedLast30Days: z.number().openapi({ description: 'Failed attempts on their email' }),
  }),
  passkeyList: z.array(
    createSelectSchema(passkey, { createdAt: z.iso.datetime().nullable() }).pick({
      id: true,
      name: true,
      deviceType: true,
      backedUp: true,
      createdAt: true,
    }),
  ),
  sessions: z.array(
    createSelectSchema(session, { createdAt: z.iso.datetime(), expiresAt: z.iso.datetime() })
      .pick({
        id: true,
        signInMethod: true,
        ipAddress: true,
        userAgent: true,
        createdAt: true,
        expiresAt: true,
      })
      .extend({ lastActiveAt: z.iso.datetime() }),
  ),
}).openapi('UserDetail')

const Stats = z
  .object({
    users: z.object({
      total: z.number(),
      admins: z.number(),
      staff: z.number().openapi({ description: 'Viewers, support, and admins' }),
      banned: z.number(),
      newThisWeek: z.number(),
      emailSignInOff: z.number(),
      withPasskey: z.number(),
    }),
    last24Hours: z.object({
      signIns: z.number(),
      failedSignIns: z.number(),
      denied: z.number(),
      adminActions: z.number(),
    }),
  })
  .openapi('AdminStats')

/** @param {Date | null | undefined} date */
const iso = (date) => (date ? date.toISOString() : null)

// mapWith(Number): some SQLite drivers return these as BigInt, which `new Date()` rejects.
const passkeyCount =
  sql`(select count(*) from ${passkey} where ${passkey.userId} = ${user.id})`.mapWith(Number)
const lastActive =
  sql`(select max(${session.updatedAt}) from ${session} where ${session.userId} = ${user.id} and ${session.expiresAt} > ${Date.now()})`.mapWith(
    Number,
  )

/** Banned now, by the same rule Better Auth uses: no end date, or an end date still ahead. */
const bannedNow = () =>
  and(eq(user.banned, true), or(isNull(user.banExpires), gt(user.banExpires, new Date())))

/** @param {any} row A user row with `passkeys` and `lastActiveAt` selected. */
function toSummary(row) {
  const banned = Boolean(row.banned) && (!row.banExpires || row.banExpires > new Date())
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    emailVerified: Boolean(row.emailVerified),
    role: row.role,
    banned,
    banReason: banned ? row.banReason : null,
    banExpires: banned ? iso(row.banExpires) : null,
    emailSignInEnabled: row.emailSignInEnabled !== false,
    passkeys: Number(row.passkeys ?? 0),
    lastActiveAt: row.lastActiveAt == null ? null : new Date(row.lastActiveAt).toISOString(),
    createdAt: row.createdAt.toISOString(),
  }
}

/**
 * What a staff member may do, by name, for the panel. The server checks each one again.
 *
 * @param {{ role?: string | null }} who
 */
const abilities = (who) => ({
  ban: can(who, { user: ['ban'] }),
  update: can(who, { user: ['update'] }),
  revokeSessions: can(who, { session: ['revoke'] }),
  delete: can(who, { user: ['delete'] }),
  setRole: can(who, { user: ['set-role'] }),
  exportData: can(who, { data: ['export'] }),
  reviewAccess: can(who, { access: ['review'] }),
})

const sorts = {
  createdAt: user.createdAt,
  email: user.email,
  name: user.name,
}

const listUsers = createRoute({
  method: 'get',
  path: '/users',
  tags: ['Admin'],
  summary: 'List users, with filters, sorting, and pages',
  middleware: requireStaff({ user: ['list'] }),
  request: {
    query: z.object({
      q: z.string().trim().max(200).optional().openapi({ description: 'Part of an email or name' }),
      role: z
        .enum(['staff', ...STAFF_ROLES, 'user'])
        .optional()
        .openapi({ description: '`staff` is any staff role; `user` is everyone else' }),
      status: z.enum(['active', 'banned']).optional(),
      emailSignIn: z.enum(['on', 'off']).optional(),
      sort: z.enum(['createdAt', 'email', 'name']).default('createdAt'),
      order: z.enum(['asc', 'desc']).default('desc'),
      limit: z.coerce.number().int().min(1).max(100).default(25),
      offset: z.coerce.number().int().min(0).default(0),
    }),
  },
  responses: {
    200: {
      description: 'A page of users and how many match in all',
      content: {
        'application/json': {
          schema: z.object({ items: z.array(UserSummary), total: z.number() }),
        },
      },
    },
  },
})

const getUser = createRoute({
  method: 'get',
  path: '/users/{id}',
  tags: ['Admin'],
  summary: 'One user, with passkeys and active sessions',
  middleware: requireStaff({ user: ['get'] }),
  request: { params: z.object({ id: z.string() }) },
  responses: {
    200: { description: 'The user', content: { 'application/json': { schema: UserDetail } } },
  },
})

const exportUser = createRoute({
  method: 'get',
  path: '/users/{id}/export',
  tags: ['Admin'],
  summary: "Download a copy of one person's data",
  description:
    'For answering access requests. Needs the data export permission (support or admin) and a recent passkey sign-in. Recorded in the audit log.',
  middleware: requireStaff({ data: ['export'] }, { sudo: true }),
  request: { params: z.object({ id: z.string() }) },
  responses: {
    200: { description: 'Their data', content: { 'application/json': { schema: DataExport } } },
  },
})

const resetPasskeys = createRoute({
  method: 'post',
  path: '/users/{id}/reset-passkeys',
  tags: ['Admin'],
  summary: "Remove all of one person's passkeys",
  description:
    'For someone who lost their passkey. Removes their passkeys, signs them out everywhere, and turns email sign-in on, so they can sign in with an email code and add a new passkey. Admins only, with a recent passkey sign-in. Emails the person, alerts SECURITY_EMAIL, and is recorded in the audit log. For the last admin, use `npm run user -- reset-passkeys`.',
  middleware: requireStaff({ user: ['set-role'] }, { sudo: true }),
  request: { params: z.object({ id: z.string() }) },
  responses: {
    200: {
      description: 'Their passkeys were removed',
      content: {
        'application/json': {
          schema: z.object({ removed: z.number().openapi({ description: 'Passkeys removed' }) }),
        },
      },
    },
  },
})

const stats = createRoute({
  method: 'get',
  path: '/stats',
  tags: ['Admin'],
  summary: 'Counts for the admin overview',
  middleware: requireStaff({ audit: ['read'] }),
  responses: {
    200: { description: 'Counts', content: { 'application/json': { schema: Stats } } },
  },
})

const info = createRoute({
  method: 'get',
  path: '/info',
  tags: ['Admin'],
  summary: 'The app the panel is managing',
  middleware: requireStaff({ user: ['list'] }),
  responses: {
    200: {
      description: 'App name, environment, and how long sudo mode lasts',
      content: {
        'application/json': {
          schema: z.object({
            appName: z.string(),
            environment: z.string(),
            sudoMinutes: z.number(),
            role: z.string().openapi({ description: "The signed-in staff member's role" }),
            can: z
              .record(z.string(), z.boolean())
              .openapi({ description: 'What their role allows, so the panel can hide the rest' }),
          }),
        },
      },
    },
  },
})

export const adminRoutes = createRouter()
  .openapi(info, (c) =>
    c.json(
      {
        appName: c.var.config.APP_NAME,
        environment: c.var.config.ENVIRONMENT,
        sudoMinutes: SUDO_MINUTES,
        role: c.var.user?.role ?? 'user',
        can: abilities(/** @type {any} */ (c.var.user)),
      },
      200,
    ),
  )
  .openapi(listUsers, async (c) => {
    const { q, role, status, emailSignIn, sort, order, limit, offset } = c.req.valid('query')
    const filter = and(
      q ? or(contains(user.email, q), contains(user.name, q)) : undefined,
      role === 'staff' ? withRole(STAFF_ROLES) : undefined,
      role && role !== 'staff' && role !== 'user' ? withRole([role]) : undefined,
      role === 'user' ? sql`not ${withRole(STAFF_ROLES)}` : undefined,
      status === 'banned' ? bannedNow() : undefined,
      status === 'active' ? sql`not coalesce(${bannedNow()}, false)` : undefined,
      emailSignIn ? eq(user.emailSignInEnabled, emailSignIn === 'on') : undefined,
    )
    const column = sorts[sort]
    const [rows, [{ total }]] = await Promise.all([
      c.var.db
        .select({ ...getColumns(user), passkeys: passkeyCount, lastActiveAt: lastActive })
        .from(user)
        .where(filter)
        .orderBy(order === 'asc' ? asc(column) : desc(column), desc(user.id))
        .limit(limit)
        .offset(offset),
      c.var.db.select({ total: count() }).from(user).where(filter),
    ])
    return c.json({ items: rows.map(toSummary), total }, 200)
  })
  .openapi(getUser, async (c) => {
    const { id } = c.req.valid('param')
    const row = await c.var.db.query.user.findFirst({
      where: { id },
      with: {
        passkeys: { orderBy: { createdAt: 'desc' } },
        sessions: { where: { expiresAt: { gt: new Date() } }, orderBy: { updatedAt: 'desc' } },
      },
    })
    if (!row) throw problems.create('NOT_FOUND', { detail: 'No user has this id' })
    const { passkeys, sessions } = row
    const month = ago(30 * DAY)
    const signIn = inArray(auditLog.action, SIGN_IN_ACTIONS)
    const attempted = eq(auditLog.email, row.email.toLowerCase())
    const [[last], [recent], [failed]] = await Promise.all([
      c.var.db
        .select({ at: auditLog.createdAt })
        .from(auditLog)
        .where(and(signIn, eq(auditLog.actorId, id), eq(auditLog.outcome, 'success')))
        .orderBy(desc(auditLog.id))
        .limit(1),
      c.var.db
        .select({ n: count() })
        .from(auditLog)
        .where(
          and(
            signIn,
            eq(auditLog.actorId, id),
            eq(auditLog.outcome, 'success'),
            gte(auditLog.createdAt, month),
          ),
        ),
      c.var.db
        .select({ n: count() })
        .from(auditLog)
        .where(
          and(signIn, attempted, eq(auditLog.outcome, 'failure'), gte(auditLog.createdAt, month)),
        ),
    ])
    return c.json(
      {
        ...toSummary({
          ...row,
          passkeys: passkeys.length,
          lastActiveAt: sessions[0]?.updatedAt.getTime() ?? null,
        }),
        signIns: {
          lastAt: iso(last?.at),
          last30Days: recent.n,
          failedLast30Days: failed.n,
        },
        passkeyList: passkeys.map((p) => ({
          id: p.id,
          name: p.name,
          deviceType: p.deviceType,
          backedUp: p.backedUp,
          createdAt: iso(p.createdAt),
        })),
        // Session tokens are credentials, so they're never sent. Admins sign a user out of
        // every session at once with /api/auth/admin/revoke-user-sessions.
        sessions: sessions.map((s) => ({
          id: s.id,
          signInMethod: s.signInMethod,
          ipAddress: s.ipAddress,
          userAgent: s.userAgent,
          createdAt: s.createdAt.toISOString(),
          lastActiveAt: s.updatedAt.toISOString(),
          expiresAt: s.expiresAt.toISOString(),
        })),
      },
      200,
    )
  })
  .openapi(exportUser, async (c) => {
    const { id } = c.req.valid('param')
    const data = await exportUserData(c.var.db, id)
    if (!data) throw problems.create('NOT_FOUND', { detail: 'No such user' })
    c.header('content-disposition', `attachment; filename="user-${id}.json"`)
    return c.json(/** @type {z.infer<typeof DataExport>} */ (data), 200)
  })
  .openapi(resetPasskeys, async (c) => {
    const { id } = c.req.valid('param')
    const actor = /** @type {{ id: string, email: string }} */ (c.var.user)
    if (id === actor.id) {
      throw problems.create('BAD_REQUEST', {
        detail: 'You can only reset passkeys for someone else. Remove your own in Your account.',
      })
    }
    const db = c.var.db
    const [target] = await db.select().from(user).where(eq(user.id, id)).limit(1)
    if (!target) throw problems.create('NOT_FOUND', { detail: 'No user has this id' })
    // In this order, so a failure partway leaves the account usable and a retry finishes it:
    // email sign-in goes on before the passkeys it would replace are removed.
    await db.update(user).set({ emailSignInEnabled: true }).where(eq(user.id, id))
    await db.delete(session).where(eq(session.userId, id))
    const removed = await db
      .delete(passkey)
      .where(eq(passkey.userId, id))
      .returning({ id: passkey.id })

    const { send, appName } = mailer(/** @type {Record<string, any>} */ (c.env))
    await send(target.email, emails.passkeysReset({ appName }))
    await raiseAlert(fromRequest(c), {
      kind: 'passkeys-reset',
      actorId: actor.id,
      targetId: id,
      title: `${actor.email} reset ${target.email}'s passkeys`,
      lines: [
        `${actor.email} removed ${removed.length} passkey(s) from ${target.email} and signed them out everywhere.`,
        `${target.email} can now sign in with an email code and add a new passkey.`,
        'If this was not expected, ban the account and check the audit log.',
      ],
    })
    return c.json({ removed: removed.length }, 200)
  })
  .openapi(stats, async (c) => {
    const db = c.var.db
    const day = ago(DAY)
    const week = ago(7 * DAY)
    /** @param {import('drizzle-orm').SQL | undefined} where */
    const users = async (where) => (await db.select({ n: count() }).from(user).where(where))[0].n
    /** @param {import('drizzle-orm').SQL | undefined} where */
    const events = async (where) =>
      (
        await db
          .select({ n: count() })
          .from(auditLog)
          .where(and(gte(auditLog.createdAt, day), where))
      )[0].n
    const [total, admins, staff, banned, newThisWeek, emailSignInOff, withPasskey] =
      await Promise.all([
        users(undefined),
        users(withRole(['admin'])),
        users(withRole(STAFF_ROLES)),
        users(bannedNow()),
        users(gte(user.createdAt, week)),
        users(eq(user.emailSignInEnabled, false)),
        users(sql`exists (select 1 from ${passkey} where ${passkey.userId} = ${user.id})`),
      ])
    const [signIns, failedSignIns, denied, adminActions] = await Promise.all([
      events(and(inArray(auditLog.action, SIGN_IN_ACTIONS), eq(auditLog.outcome, 'success'))),
      events(and(inArray(auditLog.action, SIGN_IN_ACTIONS), eq(auditLog.outcome, 'failure'))),
      events(eq(auditLog.outcome, 'denied')),
      events(and(like(auditLog.action, 'auth /admin/%'), eq(auditLog.method, 'POST'))),
    ])
    return c.json(
      {
        users: { total, admins, staff, banned, newThisWeek, emailSignInOff, withPasskey },
        last24Hours: { signIns, failedSignIns, denied, adminActions },
      },
      200,
    )
  })
