/**
 * Every setting this app reads besides the kit's base ones (APP_NAME, APP_URL,
 * ALLOWED_ORIGINS, ENVIRONMENT, LOG_LEVEL), as Zod fields. `config(settings)` in index.js
 * checks them on each request into `c.var.config`; code outside a request, such as the cron
 * job, uses `readSettings(env)`.
 *
 * Vars go in wrangler.jsonc. Secrets are listed in its `secrets.required`, so `wrangler deploy`
 * refuses to deploy without them; set them in .dev.vars locally and with
 * `wrangler secret put NAME --env production`. `npm run env` checks all of it.
 */
import { baseConfig, defineConfig, list } from '@codingfriend1/hono-kit'
import { z } from 'zod'

export const settings = {
  BETTER_AUTH_SECRET: z
    .string()
    .min(32, 'Use at least 32 random characters')
    .describe('Signs sessions and tokens. Secret. Changing it signs everyone out'),
  EMAIL_FROM: z.email().describe('Sender address for every email'),
  TURNSTILE_SECRET_KEY: z
    .string()
    .optional()
    .describe('Cloudflare Turnstile bot check on sign-in emails. Secret. Required in production'),
  ADMIN_EMAILS: list(z.email())
    .optional()
    .describe('Comma-separated emails that become admins when they first sign in'),
  SUPPORT_EMAIL: z
    .email()
    .optional()
    .describe('A mailbox someone reads, for replies to recovery and security emails'),
  SECURITY_EMAIL: list(z.email())
    .optional()
    .describe('Comma-separated emails for security alerts (src/security/alerts.js)'),
  AUDIT_LOG_DAYS: z.coerce
    .number()
    .int()
    .min(1)
    .default(365)
    .describe('Days to keep the audit log before the daily job deletes it'),
}

/** Reads and checks every setting from a Worker env, cached per env. */
export const readSettings = defineConfig({ ...baseConfig, ...settings })
