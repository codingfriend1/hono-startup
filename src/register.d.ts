// Types `c.var.db.query` with this app's relations (src/relations.js).
declare module '@codingfriend1/hono-kit/types' {
  interface Register {
    relations: typeof import('./relations.js').relations
  }
}

export {}
