import { DatabaseSync } from 'node:sqlite'
import { drizzle } from 'drizzle-orm/node-sqlite'
import { migrate } from 'drizzle-orm/node-sqlite/migrator'

/**
 * An in-memory database with every migration applied.
 * node:sqlite stands in for D1: both speak SQLite and run the same migrations.
 *
 * @returns {Promise<import('../src/db/client.js').Db>}
 */
export async function createTestDb() {
  const db = drizzle({ client: new DatabaseSync(':memory:') })
  migrate(db, { migrationsFolder: 'drizzle' })
  return /** @type {any} */ (db)
}
