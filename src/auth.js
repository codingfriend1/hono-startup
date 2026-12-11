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
import { authDatabase } from '@codingfriend1/hono-kit'
import { readSettings } from './settings.js'
import * as emails from './emails.js'
import { auditAuthEvent } from './audit/audit.js'
import { SIGN_IN_METHODS } from './admin/policy.js'
import {
  countFirstPasskeyAsSignIn,
  emailSignInAllowed,
  guardAdminEndpoint,
  guardEmailChange,
  guardEmailSignInSetting,
  guardPasskeyChange,
} from './auth.hooks.js'
import { STAFF_ROLES, ac, grantsStaff, roles } from './admin/roles.js'
import { mailer } from './mail.js'
import { fromRequest, raiseAlert } from './security/alerts.js'
import { newStaffAlert, notifyAfter } from './security/notices.js'

/** @typedef {{ context: { internalAdapter: { findUserByEmail: (email: string) => Promise<{ user: Record<string, unknown> } | null> } } }} AuthContext */

/**
 * Creates Better Auth for one request, since Workers pass env per request.
 *
 * @param {import('hono').Context} c
 */
export function createAuth(c) {
  const {
    APP_NAME,
    APP_URL,
    ALLOWED_ORIGINS,
    ENVIRONMENT,
    BETTER_AUTH_SECRET,
    EMAIL_FROM,
    TURNSTILE_SECRET_KEY,
    ADMIN_EMAILS = [],
    SUPPORT_EMAIL = EMAIL_FROM,
  } = readSettings(c.env)
  const admins = ADMIN_EMAILS.map((email) => email.toLowerCase())
  if (ENVIRONMENT === 'production' && !TURNSTILE_SECRET_KEY) {
    throw new Error('TURNSTILE_SECRET_KEY is required in production')
  }

  // In development, emails are printed too, so codes and links show in the terminal.
  const { send } = mailer(c.env)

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
    await send(to, { ...emails.accountRecovery({ appName: APP_NAME }), replyTo: SUPPORT_EMAIL })
    await raiseAlert(fromRequest(c), {
      kind: 'recovery-request',
      key: to.toLowerCase(),
      targetId: /** @type {string | undefined} */ (found?.user.id) ?? null,
      title: `Account recovery email sent to ${to}`,
      lines: [
        `Someone asked to sign in to ${to} by email, but email sign-in is off for that account, so it was sent account recovery steps instead.`,
        `If the owner replies to ${SUPPORT_EMAIL} asking for recovery, confirm it's really them before turning email sign-in back on. If nobody replies, someone else may be trying to get in.`,
      ],
    })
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
      // Rules for email changes, admin endpoints, passkeys, and the email sign-in setting.
      // Each is a named function in auth.hooks.js that acts only on its own endpoints.
      before: createAuthMiddleware(async (ctx) => {
        await guardEmailChange(c, ctx)
        await guardAdminEndpoint(c, ctx)
        await guardPasskeyChange(ctx)
        await guardEmailSignInSetting(ctx)
      }),
      after: createAuthMiddleware(async (ctx) => {
        await countFirstPasskeyAsSignIn(ctx)
        // Records every sign-in, failure, account change, and admin action. See src/audit.
        await auditAuthEvent(c, ctx)
        // Tells people about changes to their account, and the security contact about
        // risky ones. See src/security.
        await notifyAfter(c, ctx, { send, appName: APP_NAME, supportEmail: SUPPORT_EMAIL })
      }),
    },
    databaseHooks: {
      user: {
        create: {
          // The first admin: anyone in ADMIN_EMAILS gets the admin role when they first sign in.
          // Safe because every sign-in method here proves the person owns the email.
          // For users who already exist, run `npm run user -- make-admin email`.
          before: async (user) =>
            admins.includes(user.email.toLowerCase())
              ? { data: { ...user, role: 'admin' } }
              : undefined,
          after: async (user) => {
            if (grantsStaff(user.role)) {
              await newStaffAlert(fromRequest(c), /** @type {any} */ (user), null)
            }
          },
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
      // Staff roles (viewer, support, admin) and bans. Permissions are in src/admin/roles.js;
      // protect this app's routes with requireStaff() from src/admin/policy.js.
      admin({ ac, roles, adminRoles: [...STAFF_ROLES], defaultRole: 'user' }),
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
