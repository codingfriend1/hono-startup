import { table, id, text, boolean, timestamps } from '../db/columns.js'

export const user = table('user', {
  id: id(),
  name: text().notNull().default(''),
  email: text().notNull().unique(),
  emailVerified: boolean().notNull().default(false),
  image: text(),
  ...timestamps(),
})
