import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { migrate } from 'drizzle-orm/pglite/migrator'

/**
 * An in-memory Postgres database (PGlite) with every migration applied.
 *
 * @returns {Promise<import('../src/db/client.js').Db>}
 */
export async function createTestDb() {
  const db = drizzle({ client: new PGlite() })
  await migrate(db, { migrationsFolder: 'drizzle' })
  return /** @type {any} */ (db)
}
