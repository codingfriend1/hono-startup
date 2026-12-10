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
} from '@codingfriend1/hono-kit/d1'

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

/** The kit's adapter, with the user table above. */
export const adapter = () => ({ ...kitAdapter(), tables: { ...authTables, user } })
