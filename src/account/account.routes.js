import { createRoute, z } from '@hono/zod-openapi'
import { createRouter, currentUser, problems, requireAuth } from '@codingfriend1/hono-kit'
import { exportUserData } from './export.js'

/** The export, loosely typed: its sections are listed in export.js. */
export const DataExport = z
  .object({
    exportedAt: z.iso.datetime(),
    account: z.record(z.string(), z.unknown()),
    passkeys: z.array(z.record(z.string(), z.unknown())),
    sessions: z.array(z.record(z.string(), z.unknown())),
    notes: z.array(z.record(z.string(), z.unknown())),
    activity: z.array(z.record(z.string(), z.unknown())),
  })
  .openapi('DataExport')

/**
 * Routes for people about their own account. Mounted at /api/account. Staff export someone
 * else's data with GET /api/admin/users/{id}/export.
 */
export const accountRoutes = createRouter().openapi(
  createRoute({
    method: 'get',
    path: '/export',
    tags: ['Account'],
    summary: 'Download a copy of your data',
    description:
      'Your account, passkeys, sessions, notes, and the audit log entries about you, as JSON.',
    middleware: requireAuth(),
    responses: {
      200: {
        description: 'Your data',
        content: { 'application/json': { schema: DataExport } },
      },
    },
  }),
  async (c) => {
    const data = await exportUserData(c.var.db, currentUser(c).id)
    if (!data) throw problems.create('NOT_FOUND', { detail: 'No such account' })
    c.header('content-disposition', 'attachment; filename="my-data.json"')
    return c.json(/** @type {z.infer<typeof DataExport>} */ (data), 200)
  },
)
