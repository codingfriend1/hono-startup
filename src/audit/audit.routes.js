import { createRoute, z } from '@hono/zod-openapi'
import { and, eq } from 'drizzle-orm'
import { createRouter, pageOf, pageQuery, paginate, requireRole } from '@codingfriend1/hono-kit'
import { auditLog } from './audit-log.table.js'

const AuditEntry = z
  .object({
    id: z.string(),
    action: z.string(),
    outcome: z.string(),
    status: z.number().nullable(),
    actorId: z.string().nullable(),
    impersonatorId: z.string().nullable(),
    targetId: z.string().nullable(),
    method: z.string(),
    path: z.string(),
    ip: z.string().nullable(),
    userAgent: z.string().nullable(),
    requestId: z.string().nullable(),
    details: z.record(z.string(), z.unknown()).nullable(),
    createdAt: z.iso.datetime(),
  })
  .openapi('AuditEntry')

/** Admins review the audit trail here, newest first. Each review is itself recorded. */
export const auditRoutes = createRouter().openapi(
  createRoute({
    method: 'get',
    path: '/audit-log',
    tags: ['Admin'],
    summary: 'List audit log entries, newest first',
    middleware: [requireRole('admin')],
    request: {
      query: pageQuery({ size: 50, max: 200 }).extend({
        actorId: z.string().optional().openapi({ description: 'Only what this user did' }),
        targetId: z.string().optional().openapi({ description: 'Only admin actions on this user' }),
        outcome: z.enum(['success', 'failure', 'denied']).optional(),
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
    const { limit, cursor, actorId, targetId, outcome } = c.req.valid('query')
    const page = await paginate(c.var.db.select().from(auditLog), {
      column: auditLog.id,
      limit,
      cursor,
      filter: and(
        actorId ? eq(auditLog.actorId, actorId) : undefined,
        targetId ? eq(auditLog.targetId, targetId) : undefined,
        outcome ? eq(auditLog.outcome, outcome) : undefined,
      ),
    })
    const items = page.items.map((/** @type {any} */ row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
    }))
    return c.json({ items, nextCursor: page.nextCursor }, 200)
  },
)
