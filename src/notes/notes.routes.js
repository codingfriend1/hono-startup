import { createRoute } from '@hono/zod-openapi'
import { problemDetailsResponse } from 'hono-problem-details/openapi'
import { and, asc, eq, gt } from 'drizzle-orm'
import { currentUser, requireAuth } from '../auth/auth.middleware.js'
import { problems } from '../errors.js'
import { createRouter } from '../router.js'
import { note } from './note.table.js'
import {
  CreateNote,
  ListQuery,
  Note,
  NoteList,
  NoteParams,
  UpdateNote,
  toNote,
} from './note.schema.js'

/** An example resource. Copy this folder to start a new feature. */

/**
 * @template {import('zod').ZodType} T
 * @param {T} schema
 */
const json = (schema) => ({ content: { 'application/json': { schema } } })
const auth = { security: [{ session: [] }], middleware: [requireAuth] }
const errors = { 401: problemDetailsResponse(401), 422: problemDetailsResponse(422) }

const list = createRoute({
  ...auth,
  method: 'get',
  path: '/',
  tags: ['Notes'],
  summary: 'List your notes, oldest first',
  request: { query: ListQuery },
  responses: { 200: { description: 'A page of notes', ...json(NoteList) }, ...errors },
})

const create = createRoute({
  ...auth,
  method: 'post',
  path: '/',
  tags: ['Notes'],
  summary: 'Create a note',
  request: { body: { required: true, ...json(CreateNote) } },
  responses: { 201: { description: 'Created', ...json(Note) }, ...errors },
})

const get = createRoute({
  ...auth,
  method: 'get',
  path: '/{id}',
  tags: ['Notes'],
  summary: 'Get a note',
  request: { params: NoteParams },
  responses: {
    200: { description: 'The note', ...json(Note) },
    404: problemDetailsResponse(404),
    ...errors,
  },
})

const update = createRoute({
  ...auth,
  method: 'patch',
  path: '/{id}',
  tags: ['Notes'],
  summary: 'Update a note',
  request: { params: NoteParams, body: { required: true, ...json(UpdateNote) } },
  responses: {
    200: { description: 'Updated', ...json(Note) },
    404: problemDetailsResponse(404),
    ...errors,
  },
})

const remove = createRoute({
  ...auth,
  method: 'delete',
  path: '/{id}',
  tags: ['Notes'],
  summary: 'Delete a note',
  request: { params: NoteParams },
  responses: {
    204: { description: 'Deleted' },
    404: problemDetailsResponse(404),
    ...errors,
  },
})

/** @param {string} id */
const notFound = (id) => problems.create('NOT_FOUND', { detail: `Note ${id} does not exist` })

export const notesRoutes = createRouter()
  .openapi(list, async (c) => {
    const { limit, cursor } = c.req.valid('query')
    const owner = eq(note.userId, currentUser(c).id)
    const rows = await c.var.db
      .select()
      .from(note)
      .where(cursor ? and(owner, gt(note.id, cursor)) : owner)
      .orderBy(asc(note.id))
      .limit(limit + 1)
    const page = rows.slice(0, limit)
    const nextCursor = rows.length > limit ? (page.at(-1)?.id ?? null) : null
    return c.json({ items: page.map(toNote), nextCursor }, 200)
  })
  .openapi(create, async (c) => {
    const [row] = await c.var.db
      .insert(note)
      .values({ ...c.req.valid('json'), userId: currentUser(c).id })
      .returning()
    return c.json(toNote(row), 201)
  })
  .openapi(get, async (c) => {
    const { id } = c.req.valid('param')
    const [row] = await c.var.db
      .select()
      .from(note)
      .where(and(eq(note.id, id), eq(note.userId, currentUser(c).id)))
    if (!row) throw notFound(id)
    return c.json(toNote(row), 200)
  })
  .openapi(update, async (c) => {
    const { id } = c.req.valid('param')
    const [row] = await c.var.db
      .update(note)
      .set(c.req.valid('json'))
      .where(and(eq(note.id, id), eq(note.userId, currentUser(c).id)))
      .returning()
    if (!row) throw notFound(id)
    return c.json(toNote(row), 200)
  })
  .openapi(remove, async (c) => {
    const { id } = c.req.valid('param')
    const [row] = await c.var.db
      .delete(note)
      .where(and(eq(note.id, id), eq(note.userId, currentUser(c).id)))
      .returning({ id: note.id })
    if (!row) throw notFound(id)
    return c.body(null, 204)
  })
