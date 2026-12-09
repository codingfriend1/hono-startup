import { crud } from '@codingfriend1/hono-kit'
import { note } from './note.table.js'

/** Example feature: each user's notes, with list, create, get, update, and delete. */
export const notesRoutes = crud(note, {
  ownedBy: 'userId',
  fields: {
    title: (s) => s.trim().min(1).max(200),
    body: (s) => s.max(10_000),
  },
})
