import { table, id, text, timestamp, timestamps, index } from '../db/columns.js'
import { user } from './user.table.js'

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
    ...timestamps(),
  },
  (t) => [index('session_user_id_idx').on(t.userId)],
)
