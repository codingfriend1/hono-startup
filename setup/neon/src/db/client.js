/**
 * Database client for Postgres (Neon) through Cloudflare Hyperdrive.
 * Hyperdrive pools connections globally, so opening a client per request is fast.
 */
import { Client } from 'pg'
import { drizzle } from 'drizzle-orm/node-postgres'
import { sql } from 'drizzle-orm'

export const provider = /** @type {const} */ ('pg')

/** @param {Client} client */
const connect = (client) => drizzle({ client })

/** @typedef {ReturnType<typeof connect>} Db */

/**
 * Opens a database for one request. `close` releases it when the request ends.
 *
 * @param {Env} env
 * @returns {Promise<{ db: Db, close: () => Promise<void> }>}
 */
export async function createDb(env) {
  const client = new Client({ connectionString: env.HYPERDRIVE.connectionString })
  await client.connect()
  return { db: connect(client), close: () => client.end() }
}

/**
 * Cheap query used by the readiness check.
 *
 * @param {Db} db
 */
export async function ping(db) {
  await db.execute(sql`select 1`)
}
