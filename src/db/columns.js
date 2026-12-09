/**
 * Column helpers for SQLite (Cloudflare D1).
 *
 * Every table file builds its columns from these helpers, so table files stay the same
 * whichever database you choose. `npm run setup` swaps this file for the Postgres version.
 */
import { snakeCase, text, integer } from 'drizzle-orm/sqlite-core'

import { uuidv7 } from './uuid.js'

export { text, integer, index, uniqueIndex } from 'drizzle-orm/sqlite-core'
/** Defines a table whose camelCase column names are stored as snake_case. */
export const table = snakeCase.table

/** Text primary key, filled with a UUID v7. */
export const id = () => text().primaryKey().$defaultFn(uuidv7)

export const boolean = () => integer({ mode: 'boolean' })

/** Stored as Unix milliseconds, read as a `Date`. */
export const timestamp = () => integer({ mode: 'timestamp_ms' })

/** Unix milliseconds stored as a number. */
export const bigint = () => integer()

/** `createdAt` and `updatedAt`, filled automatically. */
export const timestamps = () => ({
  createdAt: timestamp()
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: timestamp()
    .notNull()
    .$defaultFn(() => new Date())
    .$onUpdateFn(() => new Date()),
})
