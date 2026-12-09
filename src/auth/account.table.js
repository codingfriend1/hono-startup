import { table, id, text, timestamp, timestamps, index } from '../db/columns.js'
import { user } from './user.table.js'

export const account = table(
  'account',
  {
    id: id(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accountId: text().notNull(),
    providerId: text().notNull(),
    accessToken: text(),
    refreshToken: text(),
    idToken: text(),
    accessTokenExpiresAt: timestamp(),
    refreshTokenExpiresAt: timestamp(),
    scope: text(),
    password: text(),
    ...timestamps(),
  },
  (t) => [index('account_user_id_idx').on(t.userId)],
)
