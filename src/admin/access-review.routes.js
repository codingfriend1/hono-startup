import { createRoute, z } from '@hono/zod-openapi'
import { createRouter, currentUser } from '@codingfriend1/hono-kit'
import { audit } from '../audit/audit.js'
import { requireStaff } from './policy.js'
import {
  REVIEW_ACTION,
  REVIEW_DAYS,
  STALE_DAYS,
  lastReview,
  listStaff,
  reviewDueAt,
} from './access-review.js'

const StaffMember = z
  .object({
    id: z.string(),
    name: z.string(),
    email: z.string(),
    role: z.string(),
    banned: z.boolean(),
    passkeys: z.number(),
    createdAt: z.iso.datetime().nullable(),
    lastSignInAt: z.iso.datetime().nullable(),
    lastActiveAt: z.iso.datetime().nullable(),
    stale: z.boolean().openapi({ description: `Not seen in ${STALE_DAYS} days` }),
  })
  .openapi('StaffMember')

const Review = z
  .object({
    at: z.iso.datetime(),
    by: z.string().nullable(),
    notes: z.string().nullable(),
    staffCount: z.number().nullable(),
  })
  .openapi('AccessReview')

const AccessReviewState = z
  .object({
    staff: z.array(StaffMember),
    lastReview: Review.nullable(),
    dueAt: z.iso
      .datetime()
      .nullable()
      .openapi({ description: 'Null when there has never been one' }),
    reviewDays: z.number(),
    staleDays: z.number(),
  })
  .openapi('AccessReviewState')

/** @param {any} db */
async function state(db) {
  const [staff, last] = await Promise.all([listStaff(db), lastReview(db)])
  return {
    staff,
    lastReview: last,
    dueAt: reviewDueAt(last),
    reviewDays: REVIEW_DAYS,
    staleDays: STALE_DAYS,
  }
}

/**
 * Periodic review of who has staff access. Mounted at /api/admin. See access-review.js.
 */
export const accessReviewRoutes = createRouter()
  .openapi(
    createRoute({
      method: 'get',
      path: '/access-review',
      tags: ['Admin'],
      summary: 'Everyone with staff access, and when access was last reviewed',
      middleware: requireStaff({ audit: ['read'] }),
      responses: {
        200: {
          description: 'Staff and the last review',
          content: { 'application/json': { schema: AccessReviewState } },
        },
      },
    }),
    async (c) => c.json(await state(c.var.db), 200),
  )
  .openapi(
    createRoute({
      method: 'post',
      path: '/access-review',
      tags: ['Admin'],
      summary: 'Record that staff access was reviewed',
      description:
        'Admins only, with a recent passkey sign-in. Remove access nobody needs first; the record keeps who had access at the time.',
      middleware: requireStaff({ access: ['review'] }, { sudo: true }),
      request: {
        body: {
          content: {
            'application/json': {
              schema: z.object({
                notes: z
                  .string()
                  .trim()
                  .max(2000)
                  .optional()
                  .openapi({ description: 'What changed, such as who was removed' }),
              }),
            },
          },
        },
      },
      responses: {
        200: {
          description: 'Staff and the new review',
          content: { 'application/json': { schema: AccessReviewState } },
        },
      },
    }),
    async (c) => {
      const { notes } = c.req.valid('json')
      const staff = await listStaff(c.var.db)
      await audit(c, {
        action: REVIEW_ACTION,
        outcome: 'success',
        actorId: currentUser(c).id,
        details: {
          ...(notes ? { notes } : {}),
          staff: staff.map(({ email, role, lastSignInAt }) => ({ email, role, lastSignInAt })),
        },
        important: true,
      })
      return c.json(await state(c.var.db), 200)
    },
  )
