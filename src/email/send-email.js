import { getConfig } from '../config.js'

/**
 * @typedef {object} Email
 * @property {string} to
 * @property {string} subject
 * @property {string} text
 * @property {string} [html]
 */

/**
 * Sends one email through Cloudflare Email Service.
 * Locally, `wrangler dev` logs the email instead of sending it.
 * To switch providers, change only this function.
 *
 * @param {Env} env
 * @param {Email} email
 */
export async function sendEmail(env, email) {
  const { APP_NAME, EMAIL_FROM } = getConfig(env)
  await env.EMAIL.send({ from: { email: EMAIL_FROM, name: APP_NAME }, ...email })
}
