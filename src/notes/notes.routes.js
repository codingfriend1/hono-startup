import { crud } from '@codingfriend1/hono-kit'
import { note } from './note.table.js'

/**
 * Example feature: each signed-in user's notes, with list, get, create, update, and delete.
 * `crud` requires a session by default; add your own routes with `.openapi()` or `.get()`.
 */
export const notes = crud(note, {
  ownedBy: 'userId',
  fields: {
    title: (s) => s.trim().min(1).max(200),
    body: (s) => s.max(10_000),
  },
})
