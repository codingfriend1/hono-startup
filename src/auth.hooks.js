/**
 * The rules src/auth.js runs around Better Auth's endpoints, one named function each. Every
 * function checks `ctx.path` itself and does nothing for other endpoints, so auth.js calls
 * them all in order from `hooks.before` and `hooks.after`, as Better Auth's docs describe:
 * https://www.better-auth.com/docs/concepts/hooks
 */
import { APIError, freshSessionMiddleware, getSessionFromCtx, isAPIError } from 'better-auth/api'
import {
  adminSessionProblem,
  needsSudo,
  passkeyChangeProblem,
  staffTargetProblem,
} from './admin/policy.js'
import { rememberBefore } from './security/notices.js'

/** @typedef {Parameters<Parameters<typeof import('better-auth/api').createAuthMiddleware>[0]>[0]} AuthContext */

/**
 * Whether email codes and magic links may sign in to this user. New users may.
 *
 * @param {Record<string, unknown> | null | undefined} user
 */
export const emailSignInAllowed = (user) => user?.emailSignInEnabled !== false

/** @param {{ code: string, message: string }} problem */
const forbidden = ({ code, message }) =>
  APIError.fromStatus('FORBIDDEN', { code: code.toUpperCase().replaceAll('-', '_'), message })

/** @param {AuthContext} ctx @param {string} userId */
const countPasskeys = (ctx, userId) =>
  ctx.context.adapter.count({ model: 'passkey', where: [{ field: 'userId', value: userId }] })

/**
 * Changing email needs a recent sign-in (within `session.freshAge`, a day by default).
 * Otherwise it fails with SESSION_NOT_FRESH, and the client has the person sign in again.
 *
 * @param {import('hono').Context} c
 * @param {AuthContext} ctx
 */
export async function guardEmailChange(c, ctx) {
  if (ctx.path !== '/email-otp/request-email-change' && ctx.path !== '/email-otp/change-email') {
    return
  }
  await freshSessionMiddleware(ctx)
  if (ctx.path === '/email-otp/change-email') {
    const current = await getSessionFromCtx(ctx)
    if (current) await rememberBefore(c, ctx, /** @type {any} */ (current.user))
  }
}

/**
 * Admin endpoints need a passkey sign-in, and changes a recent one (sudo mode). Only admins
 * change staff accounts. The admin plugin checks each role's permissions itself. See
 * src/admin/policy.js.
 *
 * @param {import('hono').Context} c
 * @param {AuthContext} ctx
 */
export async function guardAdminEndpoint(c, ctx) {
  if (!ctx.path.startsWith('/admin/')) return
  const current = await getSessionFromCtx(ctx)
  if (!current) return // the admin plugin answers 401
  const problem = adminSessionProblem(current.session, { sudo: needsSudo(ctx.path) })
  if (problem) throw forbidden(problem)
  const targetId = ctx.body?.userId
  if (needsSudo(ctx.path) && typeof targetId === 'string') {
    const target = await ctx.context.internalAdapter.findUserById(targetId)
    const denied = staffTargetProblem(
      /** @type {any} */ (current.user),
      /** @type {any} */ (target),
    )
    if (denied) throw forbidden(denied)
  }
  await rememberBefore(c, ctx, /** @type {any} */ (current.user))
}

/**
 * Staff change passkeys only with a recent passkey sign-in, once they have one. With email
 * sign-in off, passkeys are the only way in, so the last one can't be removed.
 *
 * @param {AuthContext} ctx
 */
export async function guardPasskeyChange(ctx) {
  const paths = [
    '/passkey/generate-register-options',
    '/passkey/verify-registration',
    '/passkey/delete-passkey',
  ]
  if (!paths.includes(ctx.path)) return
  const current = await getSessionFromCtx(ctx)
  if (!current) return
  const passkeys = await countPasskeys(ctx, current.user.id)
  const problem = passkeyChangeProblem(current.user, current.session, passkeys)
  if (problem) throw forbidden(problem)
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

/**
 * People change their own email sign-in setting with a recent sign-in, and turn it off only
 * once they have a passkey. Admins change anyone's with /admin/update-user.
 *
 * @param {AuthContext} ctx
 */
export async function guardEmailSignInSetting(ctx) {
  if (ctx.path !== '/update-user' || ctx.body?.emailSignInEnabled === undefined) return
  await freshSessionMiddleware(ctx)
  const current = await getSessionFromCtx(ctx)
  if (current && ctx.body.emailSignInEnabled === false) {
    if ((await countPasskeys(ctx, current.user.id)) === 0) {
      throw APIError.fromStatus('BAD_REQUEST', {
        code: 'PASSKEY_REQUIRED',
        message: 'Add a passkey before turning off email sign-in',
      })
    }
  }
}

/**
 * Making your first passkey counts as signing in with it, so new staff don't get a second
 * passkey prompt right after the first. It's as strong as the usual path (email code, add a
 * passkey, sign in with it); later passkeys need a passkey sign-in anyway.
 *
 * @param {AuthContext} ctx
 */
export async function countFirstPasskeyAsSignIn(ctx) {
  if (ctx.path !== '/passkey/verify-registration' || isAPIError(ctx.context.returned)) return
  const current = await getSessionFromCtx(ctx)
  if (!current || current.session.signInMethod === 'passkey') return
  if ((await countPasskeys(ctx, current.user.id)) === 1) {
    await ctx.context.internalAdapter.updateSession(current.session.token, {
      signInMethod: 'passkey',
    })
  }
}
