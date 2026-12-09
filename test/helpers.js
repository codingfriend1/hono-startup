import { createApp } from '../src/app.js'
import { createTestDb } from './test-db.js'

/**
 * A fresh app backed by an in-memory database with all migrations applied.
 * Emails are captured in `emails` instead of being sent.
 */
export async function createTestApp() {
  const db = await createTestDb()

  /** @type {{ to: string, subject: string, text: string }[]} */
  const emails = []
  const env = /** @type {Env} */ (
    /** @type {unknown} */ ({
      APP_NAME: 'Test App',
      APP_URL: 'http://localhost',
      ALLOWED_ORIGINS: 'http://localhost',
      EMAIL_FROM: 'test@example.com',
      ENVIRONMENT: 'test',
      LOG_LEVEL: 'silent',
      DOCS_ENABLED: 'true',
      BETTER_AUTH_SECRET: 'test-secret-that-is-at-least-32-characters-long',
      EMAIL: { send: async (/** @type {any} */ email) => void emails.push(email) },
    })
  )

  const app = createApp({
    createDb: async () => ({ db, close: async () => {} }),
  })

  /**
   * @param {string} path
   * @param {RequestInit} [init]
   */
  const request = (path, init) =>
    app.request(path, { ...init, headers: { origin: 'http://localhost', ...init?.headers } }, env)

  /**
   * Signs in with an email code and returns the session cookie.
   *
   * @param {string} [email]
   */
  async function signIn(email = 'user@example.com') {
    const json = { 'content-type': 'application/json' }
    await request('/auth/email-otp/send-verification-otp', {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ email, type: 'sign-in' }),
    })
    const otp = emails.at(-1)?.text.match(/\d{6}/)?.[0]
    const response = await request('/auth/sign-in/email-otp', {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ email, otp }),
    })
    const cookie = response.headers.get('set-cookie')?.split(';')[0]
    if (!cookie) throw new Error(`Sign-in failed: ${response.status} ${await response.text()}`)
    return cookie
  }

  return { app, db, env, emails, request, signIn }
}
