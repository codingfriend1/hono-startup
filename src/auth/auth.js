import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { emailOTP } from 'better-auth/plugins/email-otp'
import { captcha } from 'better-auth/plugins/captcha'
import { openAPI } from 'better-auth/plugins/open-api'
import { passkey } from '@better-auth/passkey'
import { getConfig } from '../config.js'
import { provider } from '../db/client.js'
import * as schema from '../db/schema.js'
import { sendEmail } from '../email/send-email.js'
import { signInCodeEmail } from '../email/templates.js'

export const AUTH_BASE_PATH = '/auth'

/**
 * Passwordless auth: email one-time codes and passkeys.
 * Created per request because Workers only expose env and bindings inside a request.
 *
 * @param {{ db: import('../db/client.js').Db, env: Env }} deps
 */
export function createAuth({ db, env }) {
  const config = getConfig(env)
  const { hostname } = new URL(config.APP_URL)

  return betterAuth({
    appName: config.APP_NAME,
    baseURL: config.APP_URL,
    basePath: AUTH_BASE_PATH,
    secret: config.BETTER_AUTH_SECRET,
    trustedOrigins: config.ALLOWED_ORIGINS,
    database: drizzleAdapter(db, { provider, schema }),
    // Stored in the database so limits hold across Worker isolates.
    rateLimit: { enabled: config.ENVIRONMENT !== 'test', storage: 'database' },
    plugins: [
      emailOTP({
        expiresIn: 300,
        sendVerificationOTP: ({ email, otp }) =>
          sendEmail(env, { to: email, ...signInCodeEmail({ appName: config.APP_NAME, otp }) }),
      }),
      // For one sign-in across subdomains, set rpID to your root domain, such as example.com.
      passkey({ rpID: hostname, rpName: config.APP_NAME, origin: config.ALLOWED_ORIGINS }),
      // Interactive docs at /auth/reference, schema at /auth/open-api/generate-schema.
      openAPI(),
      ...(config.TURNSTILE_SECRET_KEY
        ? [
            captcha({
              provider: 'cloudflare-turnstile',
              secretKey: config.TURNSTILE_SECRET_KEY,
              endpoints: ['/email-otp/send-verification-otp'],
            }),
          ]
        : []),
    ],
  })
}

/** @typedef {ReturnType<typeof createAuth>} Auth */
/** @typedef {Auth['$Infer']['Session']['user']} User */
/** @typedef {Auth['$Infer']['Session']['session']} Session */
