/**
 * Sign-in with Better Auth: email codes, magic links, passkeys, roles, Turnstile, and
 * database-backed rate limits. Change anything here; options are documented at
 * https://www.better-auth.com/docs/reference/options
 */
import { betterAuth } from 'better-auth'
import {
  APIError,
  createAuthMiddleware,
  freshSessionMiddleware,
  getSessionFromCtx,
  isAPIError,
} from 'better-auth/api'
import { createAccessControl } from 'better-auth/plugins/access'
import { admin } from 'better-auth/plugins/admin'
import { adminAc, defaultStatements } from 'better-auth/plugins/admin/access'
import { captcha } from 'better-auth/plugins/captcha'
import { emailOTP } from 'better-auth/plugins/email-otp'
import { magicLink } from 'better-auth/plugins/magic-link'
import { openAPI } from 'better-auth/plugins/open-api'
import { passkey } from '@better-auth/passkey'
import { authDatabase, defineConfig, list, sendEmail } from '@codingfriend1/hono-kit'
import { z } from 'zod'
import * as emails from './emails.js'
import { auditAuthEvent } from './audit/audit.js'
import {
  SIGN_IN_METHODS,
  adminSessionProblem,
  needsSudo,
  passkeyChangeProblem,
} from './admin/policy.js'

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

const changeEmailPaths = ['/email-otp/request-email-change', '/email-otp/change-email']
const passkeyChangePaths = [
  '/passkey/generate-register-options',
  '/passkey/verify-registration',
  '/passkey/delete-passkey',
]

/** @param {{ code: string, message: string }} problem */
const forbidden = ({ code, message }) =>
  APIError.fromStatus('FORBIDDEN', { code: code.toUpperCase().replaceAll('-', '_'), message })

/**
 * What each role may do through the admin endpoints. Admins keep Better Auth's default
 * permissions (list, view, update, and delete users, set roles, ban, and revoke sessions)
 * except impersonation and passwords: this app has no passwords, and an admin acting as a
 * user can't be told apart from that user in the audit log. To support someone, view their
 * account with /admin/get-user and change it with /admin/update-user; both are recorded.
 */
const ac = createAccessControl(defaultStatements)
const notForAdmins = ['impersonate', 'impersonate-admins', 'set-password']
const roles = {
  admin: ac.newRole({
    ...adminAc.statements,
    user: adminAc.statements.user.filter((action) => !notForAdmins.includes(action)),
  }),
  user: ac.newRole({ user: [], session: [] }),
}

/** @typedef {{ context: { internalAdapter: { findUserByEmail: (email: string) => Promise<{ user: Record<string, unknown> } | null> } } }} AuthContext */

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

  /**
   * Sends a sign-in code or link, or account recovery steps instead when email sign-in is
   * off for the account. Either way the request gets the same response, so it doesn't
   * reveal the setting. A code or link that isn't sent is still stored, but can't sign in
   * (see session.create.before).
   *
   * @param {string} to
   * @param {AuthContext | undefined} ctx
   * @param {{ subject: string, text: string }} message
   * @param {string} [type] An email code's type. Only sign-in codes and links depend on the
   *   setting; other code types, such as email verification, don't sign in.
   */
  const sendSignIn = async (to, ctx, message, type = 'sign-in') => {
    if (type !== 'sign-in') return send(to, message)
    const found = await ctx?.context.internalAdapter.findUserByEmail(to)
    if (emailSignInAllowed(found?.user)) return send(to, message)
    return send(to, { ...emails.accountRecovery({ appName: APP_NAME }), replyTo: SUPPORT_EMAIL })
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
      // People delete their own account with POST /delete-user, then the link emailed to
      // them, opened where they're signed in. Admins use POST /admin/remove-user. Notes,
      // sessions, and passkeys go with the account; the audit log keeps its record.
      deleteUser: {
        enabled: true,
        deleteTokenExpiresIn: emails.DELETE_ACCOUNT_MINUTES * 60,
        sendDeleteAccountVerification: ({ user, url }) =>
          send(user.email, emails.deleteAccount({ appName: APP_NAME, url })),
      },
      additionalFields: {
        // Per-account switch for email codes and magic links. People change their own with
        // POST /update-user (with a recent sign-in, and a passkey to turn it off); admins change
        // anyone's with POST /admin/update-user { userId, data: { emailSignInEnabled } }.
        // Passkeys still work when it is off.
        emailSignInEnabled: { type: 'boolean', defaultValue: true, required: false },
      },
    },
    session: {
      // How each session signed in. Admin requests need `passkey`; see src/admin/policy.js.
      additionalFields: {
        signInMethod: { type: 'string', required: false, input: false },
      },
    },
    hooks: {
      // Changing email needs a recent sign-in (within session.freshAge, which Better Auth
      // defaults to 1 day). Otherwise it fails with SESSION_NOT_FRESH, and the client should
      // have the person sign in again first.
      before: createAuthMiddleware(async (ctx) => {
        if (changeEmailPaths.includes(ctx.path)) await freshSessionMiddleware(ctx)
        // Admin endpoints need a passkey sign-in, and changes a recent one. See src/admin/policy.js.
        // The admin plugin checks the role itself.
        if (ctx.path.startsWith('/admin/')) {
          const current = await getSessionFromCtx(ctx)
          if (!current) return // the admin plugin answers 401
          const problem = adminSessionProblem(current.session, { sudo: needsSudo(ctx.path) })
          if (problem) throw forbidden(problem)
        }
        /** @param {string} userId */
        const countPasskeys = (userId) =>
          ctx.context.adapter.count({
            model: 'passkey',
            where: [{ field: 'userId', value: userId }],
          })
        if (passkeyChangePaths.includes(ctx.path)) {
          const current = await getSessionFromCtx(ctx)
          if (!current) return
          const passkeys = await countPasskeys(current.user.id)
          const problem = passkeyChangeProblem(current.user, current.session, passkeys)
          if (problem) throw forbidden(problem)
          // With email sign-in off, passkeys are the only way in: keep at least one.
          if (
            ctx.path === '/passkey/delete-passkey' &&
            !emailSignInAllowed(current.user) &&
            passkeys <= 1
          ) {
            throw APIError.fromStatus('BAD_REQUEST', {
              code: 'LAST_PASSKEY',
              message: 'Add another passkey or turn email sign-in back on first',
            })
          }
        }
        // People change their own email sign-in setting with a recent sign-in, and turn it
        // off only once they have a passkey. Admins change anyone's with /admin/update-user.
        if (ctx.path === '/update-user' && ctx.body?.emailSignInEnabled !== undefined) {
          await freshSessionMiddleware(ctx)
          const current = await getSessionFromCtx(ctx)
          if (current && ctx.body.emailSignInEnabled === false) {
            if ((await countPasskeys(current.user.id)) === 0) {
              throw APIError.fromStatus('BAD_REQUEST', {
                code: 'PASSKEY_REQUIRED',
                message: 'Add a passkey before turning off email sign-in',
              })
            }
          }
        }
      }),
      after: createAuthMiddleware(async (ctx) => {
        // Records every sign-in, failure, account change, and admin action. See src/audit.
        await auditAuthEvent(c, ctx)
        // Tell people when a passkey is added, in case it wasn't them.
        const added = ctx.context.returned
        if (ctx.path === '/passkey/verify-registration' && added && !isAPIError(added)) {
          const current = ctx.context.session
          if (current) await send(current.user.email, emails.passkeyAdded({ appName: APP_NAME }))
        }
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
      },
      session: {
        create: {
          before: async (session, ctx) => {
            const signInMethod =
              SIGN_IN_METHODS[/** @type {keyof typeof SIGN_IN_METHODS} */ (ctx?.path ?? '')] ?? null
            // Codes and links sent before email sign-in was turned off can't sign in either.
            if (ctx && (signInMethod === 'email-otp' || signInMethod === 'magic-link')) {
              const found = await ctx.context.internalAdapter.findUserById(session.userId)
              if (!emailSignInAllowed(found)) {
                throw APIError.fromStatus('FORBIDDEN', {
                  code: 'EMAIL_SIGN_IN_DISABLED',
                  message: 'Email sign-in is turned off for this account',
                })
              }
            }
            return { data: { ...session, signInMethod } }
          },
        },
      },
    },
    plugins: [
      // A 6-digit code by email. Good for mobile apps and any device.
      emailOTP({
        expiresIn: emails.SIGN_IN_MINUTES * 60,
        // Store only a hash of the code, so a database leak doesn't expose live codes.
        storeOTP: 'hashed',
        // Change email with a code sent to the new address (POST /email-otp/request-email-change,
        // then POST /email-otp/change-email). Needs a recent sign-in; see hooks above.
        changeEmail: { enabled: true },
        sendVerificationOTP: ({ email, otp, type }, ctx) =>
          sendSignIn(email, ctx, emails.code({ appName: APP_NAME, otp, type }), type),
      }),
      // A one-click link by email. The link signs in, then redirects to the
      // callbackURL the frontend passed, which must be in ALLOWED_ORIGINS.
      magicLink({
        expiresIn: emails.SIGN_IN_MINUTES * 60,
        storeToken: 'hashed',
        sendMagicLink: ({ email, url }, ctx) =>
          sendSignIn(email, ctx, emails.magicLink({ appName: APP_NAME, url })),
      }),
      // Roles and bans, with the permissions in `roles` above. Protect routes with
      // requireAuth('admin').
      admin({ ac, roles, adminRoles: ['admin'], defaultRole: 'user' }),
      // Set rpID to your root domain to share passkeys across subdomains. Passkeys work on
      // the API's own origin too, where the admin panel lives (/admin).
      passkey({
        rpID: new URL(APP_URL).hostname,
        rpName: APP_NAME,
        origin: [...new Set([new URL(APP_URL).origin, ...ALLOWED_ORIGINS])],
      }),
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
