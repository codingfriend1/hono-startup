import { sql } from 'drizzle-orm'
import { testApp } from '@codingfriend1/hono-kit/test'
import { testDatabase } from '@codingfriend1/hono-kit/d1/test'
import { app } from '../src/index.js'
import { relations } from '../src/relations.js'

/**
 * A fresh app on an in-memory database, with `request`, `fetch`, `signIn`, `signInAdmin`,
 * `usePasskey`, `addPasskey`, `run`, and `emails`.
 *
 * @param {Record<string, unknown>} [env] Settings to override, such as `{ ADMIN_EMAILS: 'a@example.com' }`.
 */
export async function setup(env) {
  const test = testApp(app, { db: await testDatabase({ relations }), env })

  /** Runs a raw SQL statement on the test database. @param {import('drizzle-orm').SQL} statement */
  const run = (statement) => test.db.run(statement)

  /**
   * Signs in as an admin the way the panel does: with a passkey. Tests can't use a real
   * authenticator, so this signs in with a code and then marks the session as a passkey
   * sign-in. Pass `signedInMinutesAgo` to test sudo mode.
   *
   * @param {string} [email]
   * @param {{ signedInMinutesAgo?: number }} [options]
   * @returns {Promise<string>} The session cookie.
   */
  async function signInAdmin(email = 'admin@example.com', { signedInMinutesAgo = 0 } = {}) {
    const cookie = await test.signIn(email, { role: 'admin' })
    await usePasskey(email, { signedInMinutesAgo })
    return cookie
  }

  /**
   * Marks this person's sessions as passkey sign-ins, made some minutes ago.
   *
   * @param {string} email
   * @param {{ signedInMinutesAgo?: number }} [options]
   */
  async function usePasskey(email, { signedInMinutesAgo = 0 } = {}) {
    const createdAt = Date.now() - signedInMinutesAgo * 60_000
    await run(sql`update session set sign_in_method = 'passkey', created_at = ${createdAt}
      where user_id = (select id from "user" where email = ${email})`)
  }

  /**
   * Gives this person a stored passkey, as if they had added one. It can't sign in, since
   * tests have no authenticator, but it counts for rules that need a passkey.
   *
   * @param {string} email
   */
  async function addPasskey(email) {
    await run(sql`insert into passkey (id, user_id, name, public_key, credential_id, counter,
      device_type, backed_up, created_at)
      select ${crypto.randomUUID()}, id, 'Test key', 'key', ${crypto.randomUUID()}, 0,
        'multiDevice', 1, ${Date.now()} from "user" where email = ${email}`)
  }

  return { ...test, run, signInAdmin, usePasskey, addPasskey }
}
