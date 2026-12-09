/**
 * Database client for Cloudflare D1. `npm run setup` swaps this file for the Postgres version.
 */
import { drizzle } from 'drizzle-orm/d1'
import { sql } from 'drizzle-orm'

export const provider = /** @type {const} */ ('sqlite')

/** @param {D1Database} binding */
const connect = (binding) => drizzle(binding)

/** @typedef {ReturnType<typeof connect>} Db */

/**
 * Opens a database for one request. `close` releases it when the request ends.
 *
 * @param {Env} env
 * @returns {Promise<{ db: Db, close: () => Promise<void> }>}
 */
export async function createDb(env) {
  return { db: connect(env.DB), close: async () => {} }
}

/**
 * Cheap query used by the readiness check.
 *
 * @param {Db} db
 */
export async function ping(db) {
  await db.run(sql`select 1`)
}
