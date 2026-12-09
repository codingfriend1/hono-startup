import { createApp, passwordless } from '@codingfriend1/hono-kit'
import { database } from './db.js'
import { notesRoutes } from './notes/notes.routes.js'

const app = createApp({
  db: database(),
  auth: passwordless(),
  routes: {
    '/notes': notesRoutes,
  },
})

export default app

/** Route types for the `hc` client. */
/** @typedef {typeof app} AppType */
