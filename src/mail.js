/**
 * Sends this app's emails through Cloudflare Email Service. Wording lives in emails.js.
 */
import { sendEmail } from '@codingfriend1/hono-kit'
import { readSettings } from './settings.js'

/** @typedef {{ subject: string, text: string, replyTo?: string }} Message */

/**
 * A sender for this Worker's env. In development, emails are also printed to the terminal,
 * so sign-in codes and links show there.
 *
 * @param {Record<string, any>} env
 */
export function mailer(env) {
  const { APP_NAME, EMAIL_FROM, ENVIRONMENT, SECURITY_EMAIL = [] } = readSettings(env)
  /** @param {string} to @param {Message} message */
  const send = (to, message) => {
    if (ENVIRONMENT === 'development')
      console.log(`\n📧 ${to}: ${message.subject}\n\n${message.text}\n`)
    const email = { to, ...message } // the Email binding also takes replyTo
    return sendEmail(env, email, { from: EMAIL_FROM, name: APP_NAME })
  }
  return { send, appName: APP_NAME, securityContacts: SECURITY_EMAIL }
}
