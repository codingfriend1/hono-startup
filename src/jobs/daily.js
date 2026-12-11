/**
 * The daily job, run by the cron trigger in wrangler.jsonc through `scheduled` in
 * src/index.js. In order:
 *
 * 1. Archives finished days of the audit log to R2 (src/audit/archive.js), when the
 *    AUDIT_ARCHIVE binding is set. First, so nothing is purged before it's archived.
 * 2. Deletes expired data (src/retention/purge.js).
 * 3. Reminds the security contact about access reviews (src/admin/access-review.js).
 *
 * Each step runs even if an earlier one fails. The run is recorded in the audit log as
 * `cron daily`, which the health page shows, and a failed step makes the run fail, so it
 * shows as failed in the Cloudflare dashboard too. Try it locally with
 * `npm run dev -- --test-scheduled`, then open http://localhost:8787/__scheduled.
 */
import { createLogger, defineConfig, serializeError } from '@codingfriend1/hono-kit'
import { z } from 'zod'
import { adapter } from '../db.js'
import { recordAudit } from '../audit/audit.js'
import { archiveAuditLog } from '../audit/archive.js'
import { purgeExpired } from '../retention/purge.js'
import { remindAccessReview } from '../admin/access-review.js'

export const DAILY_ACTION = 'cron daily'

const settings = defineConfig({
  AUDIT_LOG_DAYS: z.coerce.number().int().min(1).default(365),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error', 'silent']).default('info'),
  ENVIRONMENT: z.enum(['development', 'test', 'production']).default('production'),
})

const source = { method: 'CRON', path: 'daily' }

/**
 * Runs each step on this database. Separate from the connection, so tests can call it.
 *
 * @param {any} db Drizzle database.
 * @param {Record<string, any>} env The Worker's env.
 * @param {{ now?: Date, logger?: ReturnType<typeof createLogger> }} [options]
 */
export async function runDailySteps(db, env, { now = new Date(), logger } = {}) {
  const { AUDIT_LOG_DAYS } = settings(env)
  /** @type {Record<string, unknown>} */
  const results = {}
  /** @type {Record<string, string>} */
  const errors = {}
  /** @param {string} name @param {() => Promise<unknown>} step */
  const run = async (name, step) => {
    try {
      results[name] = await step()
    } catch (error) {
      errors[name] = error instanceof Error ? error.message : String(error)
      logger?.error(`daily ${name} failed`, serializeError(error))
    }
  }
  const bucket = env.AUDIT_ARCHIVE
  await run('archive', async () =>
    bucket ? archiveAuditLog(db, bucket, { now }) : { skipped: 'AUDIT_ARCHIVE is not bound' },
  )
  await run('purge', () => purgeExpired(db, { now, auditLogDays: AUDIT_LOG_DAYS }))
  await run('accessReview', () => remindAccessReview({ db, env, logger, source }, { now }))
  const failed = Object.keys(errors).length > 0
  await recordAudit(
    db,
    logger,
    {
      action: DAILY_ACTION,
      outcome: failed ? 'failure' : 'success',
      details: { ...results, ...(failed ? { errors } : {}) },
      important: failed,
    },
    source,
  )
  return { results, errors }
}

/**
 * The cron handler: connects to the database and runs the steps.
 *
 * @param {Record<string, any>} env The Worker's env.
 */
export async function runDaily(env) {
  const { LOG_LEVEL, ENVIRONMENT } = settings(env)
  const logger = createLogger(
    LOG_LEVEL,
    { job: 'daily' },
    {
      format: ENVIRONMENT === 'development' ? 'pretty' : 'json',
    },
  )
  const { db, close } = await adapter().connect(env)
  try {
    const { results, errors } = await runDailySteps(db, env, { logger })
    logger.info('daily job done', results)
    if (Object.keys(errors).length) {
      throw new Error(`Daily job steps failed: ${Object.keys(errors).join(', ')}`)
    }
    return results
  } finally {
    await close()
  }
}
