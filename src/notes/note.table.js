import { table, id, text, timestamps, index } from '../db/columns.js'
import { user } from '../auth/user.table.js'

export const note = table(
  'note',
  {
    id: id(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    title: text().notNull(),
    body: text().notNull().default(''),
    ...timestamps(),
  },
  (t) => [index('note_user_id_idx').on(t.userId, t.id)],
)
