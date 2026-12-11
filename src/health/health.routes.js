/**
 * The admin panel's health page: what's deployed, whether the database is up to date, when
 * the daily job last ran, and settings that security depends on.
 */
import { createRoute, z } from '@hono/zod-openapi'
import { and, desc, eq, sql } from 'drizzle-orm'
import { createRouter } from '@codingfriend1/hono-kit'
import { auditLog } from '../audit/audit-log.table.js'
import { requireStaff } from '../admin/policy.js'
import { DAILY_ACTION } from '../jobs/daily.js'
import { MIGRATIONS } from './migrations.js'
import { HOUR } from '../time.js'
import pkg from '../../package.json' with { type: 'json' }

const Check = z.object({
  name: z.string(),
  ok: z.boolean(),
  detail: z.string(),
})

const Health = z
  .object({
    app: z.object({ name: z.string(), version: z.string(), environment: z.string() }),
    worker: z
      .object({ versionId: z.string(), versionTag: z.string(), deployedAt: z.string() })
      .nullable()
      .openapi({ description: 'From the CF_VERSION_METADATA binding; null when not bound' }),
    migrations: z.object({
      expected: z.array(z.string()),
      applied: z
        .array(z.string())
        .nullable()
        .openapi({ description: "From D1's d1_migrations table; null when it can't be read" }),
      pending: z.array(z.string()),
    }),
    dailyJob: z
      .object({
        at: z.iso.datetime(),
        outcome: z.string(),
        details: z.record(z.string(), z.unknown()).nullable(),
      })
      .nullable(),
    checks: z.array(Check),
  })
  .openapi('Health')

/** The daily job counts as late after this long. */
const LATE_HOURS = 26

/** @param {any} db @returns {Promise<string[] | null>} */
async function appliedMigrations(db) {
  try {
    const rows = await db.all(sql`select name from d1_migrations order by id`)
    return rows.map((/** @type {{ name: string }} */ row) => row.name.split('/')[0])
  } catch {
    return null // not D1, or migrations were applied another way
  }
}

export const healthRoutes = createRouter().openapi(
  createRoute({
    method: 'get',
    path: '/health',
    tags: ['Admin'],
    summary: 'Versions, migrations, the last daily job, and security settings',
    middleware: requireStaff({ audit: ['read'] }),
    responses: {
      200: { description: 'Health', content: { 'application/json': { schema: Health } } },
    },
  }),
  async (c) => {
    const env = /** @type {Record<string, any>} */ (c.env)
    const { APP_NAME, ENVIRONMENT } = c.var.config
    const applied = await appliedMigrations(c.var.db)
    const pending = applied ? MIGRATIONS.filter((name) => !applied.includes(name)) : []
    const [daily] = await c.var.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, DAILY_ACTION), eq(auditLog.method, 'CRON')))
      .orderBy(desc(auditLog.createdAt))
      .limit(1)
    const meta = env.CF_VERSION_METADATA
    const late = !daily || Date.now() - daily.createdAt.getTime() > LATE_HOURS * HOUR
    const list = (/** @type {unknown} */ value) =>
      String(value ?? '')
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean)

    const checks = [
      {
        name: 'Security alerts',
        ok: list(env.SECURITY_EMAIL).length > 0,
        detail: list(env.SECURITY_EMAIL).length
          ? `Sent to ${list(env.SECURITY_EMAIL).join(', ')}`
          : 'Set SECURITY_EMAIL so alerts are emailed. They are still recorded in the audit log.',
      },
      {
        name: 'Support mailbox',
        ok: Boolean(env.SUPPORT_EMAIL) && env.SUPPORT_EMAIL !== env.EMAIL_FROM,
        detail: env.SUPPORT_EMAIL
          ? `Recovery and security email replies go to ${env.SUPPORT_EMAIL}`
          : 'Set SUPPORT_EMAIL to a mailbox someone reads; replies go to EMAIL_FROM now.',
      },
      {
        name: 'Bot check',
        ok: Boolean(env.TURNSTILE_SECRET_KEY) || ENVIRONMENT !== 'production',
        detail: env.TURNSTILE_SECRET_KEY
          ? 'Turnstile protects the forms that send email'
          : ENVIRONMENT === 'production'
            ? 'Set TURNSTILE_SECRET_KEY: sign-in emails have no bot check'
            : 'Turnstile is off here; production requires TURNSTILE_SECRET_KEY',
      },
      {
        name: 'Audit archive',
        ok: Boolean(env.AUDIT_ARCHIVE),
        detail: env.AUDIT_ARCHIVE
          ? 'The daily job copies the audit log to R2'
          : 'Bind an R2 bucket as AUDIT_ARCHIVE; see docs/operations.md',
      },
      {
        name: 'Daily job',
        ok: !late && daily?.outcome === 'success',
        detail: !daily
          ? 'Has not run yet'
          : daily.outcome !== 'success'
            ? `Last run failed at ${daily.createdAt.toISOString()}`
            : late
              ? `Last ran at ${daily.createdAt.toISOString()}, over ${LATE_HOURS} hours ago`
              : `Last ran at ${daily.createdAt.toISOString()}`,
      },
      {
        name: 'Database migrations',
        ok: applied !== null && pending.length === 0,
        detail:
          applied === null
            ? "Couldn't read d1_migrations"
            : pending.length
              ? `Not applied: ${pending.join(', ')}. Run npm run db:migrate:remote.`
              : `All ${MIGRATIONS.length} applied`,
      },
    ]

    return c.json(
      {
        app: { name: APP_NAME, version: pkg.version, environment: ENVIRONMENT },
        worker: meta
          ? {
              versionId: String(meta.id ?? ''),
              versionTag: String(meta.tag ?? ''),
              deployedAt: String(meta.timestamp ?? ''),
            }
          : null,
        migrations: { expected: MIGRATIONS, applied, pending },
        dailyJob: daily
          ? {
              at: daily.createdAt.toISOString(),
              outcome: daily.outcome,
              details: /** @type {Record<string, unknown> | null} */ (daily.details),
            }
          : null,
        checks,
      },
      200,
    )
  },
)
