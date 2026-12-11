/**
 * Database: the adapter, column helpers, and auth tables.
 * `npm run setup` switches this file to Neon.
 */
import {
  authTables,
  d1 as kitAdapter,
  table,
  id,
  text,
  boolean,
  timestamp,
  timestamps,
  index,
} from '@codingfriend1/hono-kit/d1'
import { sql } from 'drizzle-orm'

export * from '@codingfriend1/hono-kit/d1'

/**
 * The kit's user table plus this app's own user columns. Keep the kit's columns as they
 * are, and declare each added column in `user.additionalFields` in `src/auth.js` too.
 * This export replaces the kit's `user`, so migrations and Better Auth both use it.
 */
export const user = table('user', {
  id: id(),
  name: text().notNull().default(''),
  email: text().notNull().unique(),
  emailVerified: boolean().notNull().default(false),
  image: text(),
  role: text().notNull().default('user'),
  banned: boolean().default(false),
  banReason: text(),
  banExpires: timestamp(),
  // Added by this app: whether email codes and magic links can sign in to this account.
  emailSignInEnabled: boolean().notNull().default(true),
  ...timestamps(),
})

/**
 * The kit's session table plus how the session signed in, so admin requests can require a
 * passkey. Declared in `session.additionalFields` in `src/auth.js` too.
 */
export const session = table(
  'session',
  {
    id: id(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    token: text().notNull().unique(),
    expiresAt: timestamp().notNull(),
    ipAddress: text(),
    userAgent: text(),
    impersonatedBy: text(),
    // Added by this app: `passkey`, `email-otp`, or `magic-link`.
    signInMethod: text(),
    ...timestamps(),
  },
  (t) => [index('session_user_id_idx').on(t.userId)],
)

/**
 * The kit's adapter, with the user and session tables above.
 *
 * @param {Parameters<typeof kitAdapter>[0]} [options] Such as `{ relations }` from relations.js.
 */
export const adapter = (options) => ({
  ...kitAdapter(options),
  tables: { ...authTables, user, session },
})

/** `text` with LIKE's wildcards escaped, for use with `escape '\\'`. @param {string} text */
const escapeLike = (text) => text.replace(/[\\%_]/g, '\\$&')

/**
 * SQL: the column contains `text`, ignoring case.
 *
 * @param {import('drizzle-orm').AnyColumn | import('drizzle-orm').SQL} column
 * @param {string} text
 */
export const contains = (column, text) =>
  sql`lower(${column}) like ${`%${escapeLike(text.toLowerCase())}%`} escape '\\'`

/**
 * SQL: the column starts with `text`, case and all.
 *
 * @param {import('drizzle-orm').AnyColumn | import('drizzle-orm').SQL} column
 * @param {string} text
 */
export const startsWith = (column, text) =>
  sql`${column} like ${`${escapeLike(text)}%`} escape '\\'`
