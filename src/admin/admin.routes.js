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
import { createRouter, problems } from '@codingfriend1/hono-kit'
import { passkey, session, user } from '../db.js'
import { auditLog } from '../audit/audit-log.table.js'
import { SUDO_MINUTES, requireStaff } from './policy.js'
import { STAFF_ROLES, can } from './roles.js'
import { exportUserData } from '../account/export.js'
import { DataExport } from '../account/account.routes.js'

const SIGN_IN_ACTIONS = [
  'auth /sign-in/email-otp',
  'auth /passkey/verify-authentication',
  'auth /magic-link/verify',
]

const UserSummary = z
  .object({
    id: z.string(),
    name: z.string(),
    email: z.string(),
    emailVerified: z.boolean(),
    role: z.string(),
    banned: z
      .boolean()
      .openapi({ description: 'Banned now. An expired ban counts as not banned.' }),
    banReason: z.string().nullable(),
    banExpires: z.iso.datetime().nullable(),
    emailSignInEnabled: z.boolean(),
    passkeys: z.number(),
    lastActiveAt: z.iso.datetime().nullable().openapi({ description: 'Latest session activity' }),
    createdAt: z.iso.datetime(),
  })
  .openapi('UserSummary')

const UserDetail = UserSummary.extend({
  signIns: z.object({
    lastAt: z.iso.datetime().nullable().openapi({ description: 'Latest successful sign-in' }),
    last30Days: z.number(),
    failedLast30Days: z.number().openapi({ description: 'Failed attempts on their email' }),
  }),
  passkeyList: z.array(
    z.object({
      id: z.string(),
      name: z.string().nullable(),
      deviceType: z.string(),
      backedUp: z.boolean(),
      createdAt: z.iso.datetime().nullable(),
    }),
  ),
  sessions: z.array(
    z.object({
      id: z.string(),
      signInMethod: z.string().nullable(),
      ipAddress: z.string().nullable(),
      userAgent: z.string().nullable(),
      createdAt: z.iso.datetime(),
      lastActiveAt: z.iso.datetime(),
      expiresAt: z.iso.datetime(),
    }),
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

/**
 * Has any of these roles. Better Auth stores several roles comma-separated, like `user,admin`.
 *
 * @param {readonly string[]} names
 */
export const withRole = (names) =>
  or(
    ...names.map(
      (name) => sql`(',' || replace(${user.role}, ' ', '') || ',') like ${`%,${name},%`}`,
    ),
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
    const pattern = q ? `%${q.toLowerCase().replace(/[\\%_]/g, '\\$&')}%` : undefined
    const filter = and(
      pattern
        ? or(
            like(sql`lower(${user.email})`, sql`${pattern} escape '\\'`),
            like(sql`lower(${user.name})`, sql`${pattern} escape '\\'`),
          )
        : undefined,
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
    const [row] = await c.var.db
      .select({ ...getColumns(user), passkeys: passkeyCount, lastActiveAt: lastActive })
      .from(user)
      .where(eq(user.id, id))
    if (!row) throw problems.create('NOT_FOUND', { detail: 'No user has this id' })
    const month = new Date(Date.now() - 30 * 24 * 60 * 60_000)
    const signIn = inArray(auditLog.action, SIGN_IN_ACTIONS)
    const attempted = sql`cast(${auditLog.details} as text) like ${`%"email":${JSON.stringify(row.email)}%`}`
    const [passkeys, sessions, [last], [recent], [failed]] = await Promise.all([
      c.var.db
        .select()
        .from(passkey)
        .where(eq(passkey.userId, id))
        .orderBy(desc(passkey.createdAt)),
      c.var.db
        .select()
        .from(session)
        .where(and(eq(session.userId, id), gt(session.expiresAt, new Date())))
        .orderBy(desc(session.updatedAt)),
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
        ...toSummary(row),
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
  .openapi(stats, async (c) => {
    const db = c.var.db
    const day = new Date(Date.now() - 24 * 60 * 60_000)
    const week = new Date(Date.now() - 7 * 24 * 60 * 60_000)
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
