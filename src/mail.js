/**
 * Sends this app's emails through Cloudflare Email Service. Wording lives in emails.js.
 */
import { defineConfig, list, sendEmail } from '@codingfriend1/hono-kit'
import { z } from 'zod'

const settings = defineConfig({
  APP_NAME: z.string(),
  EMAIL_FROM: z.email(),
  ENVIRONMENT: z.enum(['development', 'test', 'production']).default('production'),
  // Comma-separated. Who gets security alerts (see src/security/alerts.js).
  SECURITY_EMAIL: list().optional(),
})

/** @typedef {{ subject: string, text: string, replyTo?: string }} Message */

/**
 * A sender for this Worker's env. In development, emails are also printed to the terminal,
 * so sign-in codes and links show there.
 *
 * @param {Record<string, any>} env
 */
export function mailer(env) {
  const { APP_NAME, EMAIL_FROM, ENVIRONMENT, SECURITY_EMAIL = [] } = settings(env)
  /** @param {string} to @param {Message} message */
  const send = (to, message) => {
    if (ENVIRONMENT === 'development')
      console.log(`\n📧 ${to}: ${message.subject}\n\n${message.text}\n`)
    const email = { to, ...message } // the Email binding also takes replyTo
    return sendEmail(env, email, { from: EMAIL_FROM, name: APP_NAME })
  }
  return { send, appName: APP_NAME, securityContacts: SECURITY_EMAIL }
}
