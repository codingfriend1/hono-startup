import { testApp } from '@codingfriend1/hono-kit/test'
import { testDatabase } from '@codingfriend1/hono-kit/d1/test'
import { app } from '../src/index.js'

/**
 * A fresh app on an in-memory database, with `request`, `fetch`, `signIn`, and `emails`.
 *
 * @param {Record<string, unknown>} [env] Settings to override, such as `{ ADMIN_EMAILS: 'a@example.com' }`.
 */
export const setup = async (env) => testApp(app, { db: await testDatabase(), env })
