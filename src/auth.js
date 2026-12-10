/**
 * Sign-in with Better Auth: email codes, magic links, passkeys, roles, Turnstile, and
 * database-backed rate limits. Change anything here; options are documented at
 * https://www.better-auth.com/docs/reference/options
 */
import { betterAuth } from 'better-auth'
import { APIError, createAuthMiddleware } from 'better-auth/api'
import { admin } from 'better-auth/plugins/admin'
import { captcha } from 'better-auth/plugins/captcha'
import { emailOTP } from 'better-auth/plugins/email-otp'
import { magicLink } from 'better-auth/plugins/magic-link'
import { openAPI } from 'better-auth/plugins/open-api'
import { passkey } from '@better-auth/passkey'
import { authDatabase, defineConfig, list, sendEmail } from '@codingfriend1/hono-kit'
import { z } from 'zod'

const secrets = defineConfig({
  BETTER_AUTH_SECRET: z.string().min(32, 'Use at least 32 random characters'),
  EMAIL_FROM: z.email(),
  TURNSTILE_SECRET_KEY: z.string().optional(),
  // Comma-separated. These people become admins when their account is created.
  ADMIN_EMAILS: list().optional(),
  // Where replies to account recovery emails go. Defaults to EMAIL_FROM, so set it if that
  // address isn't read.
  SUPPORT_EMAIL: z.email().optional(),
})

/**
 * Whether email codes and magic links may sign in to this user. New users may.
 *
 * @param {Record<string, unknown> | null | undefined} user
 */
const emailSignInAllowed = (user) => user?.emailSignInEnabled !== false

/**
 * Creates Better Auth for one request, since Workers pass env per request.
 *
 * @param {import('hono').Context} c
 */
export function createAuth(c) {
  const { APP_NAME, APP_URL, ALLOWED_ORIGINS, ENVIRONMENT } = c.var.config
  const {
    BETTER_AUTH_SECRET,
    EMAIL_FROM,
    TURNSTILE_SECRET_KEY,
    ADMIN_EMAILS = [],
    SUPPORT_EMAIL = EMAIL_FROM,
  } = secrets(c.env)
  const admins = ADMIN_EMAILS.map((email) => email.toLowerCase())
  if (ENVIRONMENT === 'production' && !TURNSTILE_SECRET_KEY) {
    throw new Error('TURNSTILE_SECRET_KEY is required in production')
  }

  /** @param {string} to @param {{ subject: string, text: string, replyTo?: string }} message */
  const send = (to, message) => {
    // In development, print sign-in emails so codes and links show in the terminal.
    if (ENVIRONMENT === 'development')
      console.log(`\n📧 ${to}: ${message.subject}\n\n${message.text}\n`)
    const email = { to, ...message } // the Email binding also takes replyTo
    return sendEmail(c.env, email, { from: EMAIL_FROM, name: APP_NAME })
  }

  return betterAuth({
    appName: APP_NAME,
    baseURL: APP_URL,
    basePath: '/api/auth', // where index.js mounts auth.routes()
    secret: BETTER_AUTH_SECRET,
    trustedOrigins: ALLOWED_ORIGINS,
    database: authDatabase(c), // Drizzle on c.var.db, for D1 or Neon
    rateLimit: { enabled: ENVIRONMENT !== 'test', storage: 'database' },
    // Cloudflare puts the client's real IP in this header.
    advanced: { ipAddress: { ipAddressHeaders: ['cf-connecting-ip'] } },
    user: {
      additionalFields: {
        // Per-account switch for email codes and magic links. People change their own with
        // POST /update-user; admins change anyone's with POST /admin/update-user
        // { userId, data: { emailSignInEnabled } }. Passkeys still work when it is off.
        emailSignInEnabled: { type: 'boolean', defaultValue: true, required: false },
      },
    },
    hooks: {
      // When email sign-in is off, magic-link requests look sent but send nothing, so the
      // response doesn't reveal which accounts have it off. (Code requests are handled in
      // sendVerificationOTP below.)
      before: createAuthMiddleware(async (ctx) => {
        const email = ctx.body?.email
        if (ctx.path !== '/sign-in/magic-link' || typeof email !== 'string') return
        const found = await ctx.context.internalAdapter.findUserByEmail(email.toLowerCase())
        if (!emailSignInAllowed(found?.user)) return ctx.json({ status: true })
      }),
    },
    databaseHooks: {
      user: {
        create: {
          // The first admin: anyone in ADMIN_EMAILS gets the admin role when they first sign in.
          // Safe because every sign-in method here proves the person owns the email.
          // For users who already exist, run `npm run make-admin -- email`.
          before: async (user) =>
            admins.includes(user.email.toLowerCase())
              ? { data: { ...user, role: 'admin' } }
              : undefined,
        },
        update: {
          // Audit trail: who turned email sign-in on or off for whom.
          after: async (user, ctx) => {
            const body = ctx?.body ?? {}
            if ('emailSignInEnabled' in body || 'emailSignInEnabled' in (body.data ?? {})) {
              c.var.logger.info('email sign-in changed', {
                userId: user.id,
                enabled: user.emailSignInEnabled,
                changedBy: ctx?.context.session?.user.id,
              })
            }
          },
        },
      },
      session: {
        create: {
          // Codes and links sent before email sign-in was turned off can't sign in either.
          before: async (session, ctx) => {
            if (ctx?.path !== '/sign-in/email-otp' && ctx?.path !== '/magic-link/verify') return
            const found = await ctx.context.internalAdapter.findUserById(session.userId)
            if (!emailSignInAllowed(found)) {
              throw APIError.fromStatus('FORBIDDEN', {
                code: 'EMAIL_SIGN_IN_DISABLED',
                message: 'Email sign-in is turned off for this account',
              })
            }
          },
        },
      },
    },
    plugins: [
      // A 6-digit code by email. Good for mobile apps and any device.
      emailOTP({
        expiresIn: 300,
        // Store only a hash of the code, so a database leak doesn't expose live codes.
        storeOTP: 'hashed',
        sendVerificationOTP: async ({ email, otp, type }, ctx) => {
          const found =
            type === 'sign-in' ? await ctx?.context.internalAdapter.findUserByEmail(email) : null
          // Email sign-in is off for this account: send account recovery steps, not the code.
          // The code is still stored, but can't sign in (see session.create.before above).
          if (!emailSignInAllowed(found?.user)) {
            return send(email, {
              subject: `Your ${APP_NAME} sign-in request`,
              replyTo: SUPPORT_EMAIL,
              text: `Someone asked for a sign-in code for your ${APP_NAME} account, but sign-in codes are turned off for it.\n\nIf you've lost your passkeys and need to get back in, reply to this email to ask for account recovery. An account representative needs to confirm that the request is genuine before they can send you a sign-in code.\n\nIf you didn't ask for this, you can ignore this email.`,
            })
          }
          return send(email, {
            subject: `Your ${APP_NAME} sign-in code`,
            text: `Your sign-in code is ${otp}\n\nIt expires in 5 minutes. If you didn't ask for it, you can ignore this email.`,
          })
        },
      }),
      // A one-click link by email. The link signs in, then redirects to the
      // callbackURL the frontend passed, which must be in ALLOWED_ORIGINS.
      magicLink({
        expiresIn: 300,
        storeToken: 'hashed',
        sendMagicLink: ({ email, url }) =>
          send(email, {
            subject: `Sign in to ${APP_NAME}`,
            text: `Sign in to ${APP_NAME}:\n\n${url}\n\nThe link expires in 5 minutes. If you didn't ask for it, you can ignore this email.`,
          }),
      }),
      // Roles, bans, and impersonation. Protect routes with requireAuth('admin').
      admin({ adminRoles: ['admin'], defaultRole: 'user' }),
      // Set rpID to your root domain to share passkeys across subdomains.
      passkey({ rpID: new URL(APP_URL).hostname, rpName: APP_NAME, origin: ALLOWED_ORIGINS }),
      // Bot check on the forms that send email.
      ...(TURNSTILE_SECRET_KEY
        ? [
            captcha({
              provider: 'cloudflare-turnstile',
              secretKey: TURNSTILE_SECRET_KEY,
              endpoints: ['/email-otp/send-verification-otp', '/sign-in/magic-link'],
            }),
          ]
        : []),
      // Auth endpoints in the API reference at /docs.
      openAPI(),
    ],
  })
}
