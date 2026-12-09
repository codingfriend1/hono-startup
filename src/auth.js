/**
 * Sign-in with Better Auth: email one-time codes, passkeys, roles, Turnstile, and
 * database-backed rate limits. Change anything here; options are documented at
 * https://www.better-auth.com/docs/reference/options
 */
import { betterAuth } from 'better-auth'
import { admin } from 'better-auth/plugins/admin'
import { captcha } from 'better-auth/plugins/captcha'
import { emailOTP } from 'better-auth/plugins/email-otp'
import { openAPI } from 'better-auth/plugins/open-api'
import { passkey } from '@better-auth/passkey'
import { authDatabase, defineConfig, sendEmail } from '@codingfriend1/hono-kit'
import { z } from 'zod'

const secrets = defineConfig({
  BETTER_AUTH_SECRET: z.string().min(32, 'Use at least 32 random characters'),
  EMAIL_FROM: z.email(),
  TURNSTILE_SECRET_KEY: z.string().optional(),
})

/**
 * Creates Better Auth for one request, since Workers pass env per request.
 *
 * @param {import('hono').Context} c
 */
export function createAuth(c) {
  const { APP_NAME, APP_URL, ALLOWED_ORIGINS, ENVIRONMENT } = c.var.config
  const { BETTER_AUTH_SECRET, EMAIL_FROM, TURNSTILE_SECRET_KEY } = secrets(c.env)
  if (ENVIRONMENT === 'production' && !TURNSTILE_SECRET_KEY) {
    throw new Error('TURNSTILE_SECRET_KEY is required in production')
  }

  return betterAuth({
    appName: APP_NAME,
    baseURL: APP_URL,
    basePath: '/auth', // where index.js mounts auth.routes()
    secret: BETTER_AUTH_SECRET,
    trustedOrigins: ALLOWED_ORIGINS,
    database: authDatabase(c), // Drizzle on c.var.db, for D1 or Neon
    rateLimit: { enabled: ENVIRONMENT !== 'test', storage: 'database' },
    // Cloudflare puts the client's real IP in this header.
    advanced: { ipAddress: { ipAddressHeaders: ['cf-connecting-ip'] } },
    plugins: [
      emailOTP({
        expiresIn: 300,
        sendVerificationOTP: ({ email, otp }) =>
          sendEmail(
            c.env,
            {
              to: email,
              subject: `Your ${APP_NAME} sign-in code`,
              text: `Your sign-in code is ${otp}\n\nIt expires in 5 minutes. If you didn't ask for it, you can ignore this email.`,
            },
            { from: EMAIL_FROM, name: APP_NAME },
          ),
      }),
      // Roles, bans, and impersonation. Protect routes with requireAuth('admin').
      admin({ adminRoles: ['admin'], defaultRole: 'user' }),
      // Set rpID to your root domain to share passkeys across subdomains.
      passkey({ rpID: new URL(APP_URL).hostname, rpName: APP_NAME, origin: ALLOWED_ORIGINS }),
      // Bot check on the form that emails a code.
      ...(TURNSTILE_SECRET_KEY
        ? [
            captcha({
              provider: 'cloudflare-turnstile',
              secretKey: TURNSTILE_SECRET_KEY,
              endpoints: ['/email-otp/send-verification-otp'],
            }),
          ]
        : []),
      // Auth endpoints in the API reference at /docs.
      openAPI(),
    ],
  })
}
