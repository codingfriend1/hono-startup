import { table, id, text, integer, bigint } from '../db/columns.js'

/** Better Auth rate-limit counters. Stored in the database so limits hold across Worker isolates. */
export const rateLimit = table('rate_limit', {
  id: id(),
  key: text().notNull().unique(),
  count: integer().notNull(),
  lastRequest: bigint().notNull(),
})
