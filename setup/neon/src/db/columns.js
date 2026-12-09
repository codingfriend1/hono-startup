/**
 * Column helpers for Postgres (Neon through Hyperdrive).
 *
 * Every table file builds its columns from these helpers, so table files stay the same
 * whichever database you choose.
 */
import {
  snakeCase,
  text,
  boolean as pgBoolean,
  timestamp as pgTimestamp,
  bigint as pgBigint,
} from 'drizzle-orm/pg-core'

import { uuidv7 } from './uuid.js'

export { text, integer, index, uniqueIndex } from 'drizzle-orm/pg-core'

/** Defines a table whose camelCase column names are stored as snake_case. */
export const table = snakeCase.table

/** Text primary key, filled with a UUID v7. */
export const id = () => text().primaryKey().$defaultFn(uuidv7)

export const boolean = () => pgBoolean()

/** Stored as `timestamptz`, read as a `Date`. */
export const timestamp = () => pgTimestamp({ withTimezone: true, mode: 'date' })

/** Unix milliseconds stored as a number. */
export const bigint = () => pgBigint({ mode: 'number' })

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
