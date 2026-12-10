import { createRoute, z } from '@hono/zod-openapi'
import { and, eq, getColumns, gte, lt, or, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/sqlite-core'
import { createRouter, pageOf, pageQuery, paginate } from '@codingfriend1/hono-kit'
import { user } from '../db.js'
import { requireAdmin } from '../admin/policy.js'
import { auditLog } from './audit-log.table.js'

const actor = alias(user, 'actor')
const target = alias(user, 'target')

/** `%text%` for LIKE, with LIKE's own wildcards escaped. @param {string} text */
const contains = (text) => `%${text.toLowerCase().replace(/[\\%_]/g, '\\$&')}%`

const AuditEntry = z
  .object({
    id: z.string(),
    action: z.string(),
    outcome: z.string(),
    status: z.number().nullable(),
    actorId: z.string().nullable(),
    impersonatorId: z.string().nullable(),
    targetId: z.string().nullable(),
    actorEmail: z
      .string()
      .nullable()
      .openapi({ description: "Null when there's no actor or the account is gone" }),
    targetEmail: z.string().nullable(),
    method: z.string(),
    path: z.string(),
    ip: z.string().nullable(),
    userAgent: z.string().nullable(),
    requestId: z.string().nullable(),
    details: z.record(z.string(), z.unknown()).nullable(),
    createdAt: z.iso.datetime(),
  })
  .openapi('AuditEntry')

/**
 * Admins review the audit trail here, newest first. Each review is itself recorded.
 * Mounted at /api/admin, next to Better Auth at /api/auth.
 */
export const auditRoutes = createRouter().openapi(
  createRoute({
    method: 'get',
    path: '/audit-log',
    tags: ['Admin'],
    summary: 'List audit log entries, newest first',
    middleware: requireAdmin(),
    request: {
      query: pageQuery({ size: 50, max: 200 }).extend({
        actorId: z.string().optional().openapi({ description: 'Only what this user did' }),
        targetId: z.string().optional().openapi({ description: 'Only admin actions on this user' }),
        userId: z
          .string()
          .optional()
          .openapi({ description: 'What this user did, or what was done to them' }),
        outcome: z.enum(['success', 'failure', 'denied']).optional(),
        action: z
          .string()
          .max(200)
          .optional()
          .openapi({ description: 'Actions starting with this, such as `auth /admin/`' }),
        q: z
          .string()
          .trim()
          .max(200)
          .optional()
          .openapi({ description: 'Part of an email, IP address, or request ID' }),
        from: z.iso.datetime({ offset: true }).optional().openapi({ description: 'On or after' }),
        to: z.iso.datetime({ offset: true }).optional().openapi({ description: 'Before' }),
      }),
    },
    responses: {
      200: {
        description: 'A page of entries',
        content: { 'application/json': { schema: pageOf(AuditEntry) } },
      },
    },
  }),
  async (c) => {
    const { limit, cursor, actorId, targetId, userId, outcome, action, q, from, to } =
      c.req.valid('query')
    const query = c.var.db
      .select({ ...getColumns(auditLog), actorEmail: actor.email, targetEmail: target.email })
      .from(auditLog)
      .leftJoin(actor, eq(actor.id, auditLog.actorId))
      .leftJoin(target, eq(target.id, auditLog.targetId))
    /** @param {any} column @param {string} text */
    const has = (column, text) => sql`lower(${column}) like ${contains(text)} escape '\\'`
    const page = await paginate(/** @type {any} */ (query), {
      column: auditLog.id,
      limit,
      cursor,
      filter: and(
        actorId ? eq(auditLog.actorId, actorId) : undefined,
        targetId ? eq(auditLog.targetId, targetId) : undefined,
        userId ? or(eq(auditLog.actorId, userId), eq(auditLog.targetId, userId)) : undefined,
        outcome ? eq(auditLog.outcome, outcome) : undefined,
        action
          ? sql`${auditLog.action} like ${`${action.replace(/[\\%_]/g, '\\$&')}%`} escape '\\'`
          : undefined,
        q
          ? or(
              has(actor.email, q),
              has(target.email, q),
              // Failed sign-ins have no actor; the email they tried is in the details.
              has(sql`cast(${auditLog.details} as text)`, q),
              eq(auditLog.ip, q),
              eq(auditLog.requestId, q),
            )
          : undefined,
        from ? gte(auditLog.createdAt, new Date(from)) : undefined,
        to ? lt(auditLog.createdAt, new Date(to)) : undefined,
      ),
    })
    const items = page.items.map((/** @type {any} */ row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
    }))
    return c.json({ items, nextCursor: page.nextCursor }, 200)
  },
)
