import { z } from '@hono/zod-openapi'

export const Note = z
  .object({
    id: z.uuid(),
    title: z.string(),
    body: z.string(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .openapi('Note')

export const NoteList = z
  .object({
    items: z.array(Note),
    nextCursor: z
      .uuid()
      .nullable()
      .openapi({ description: 'Pass as `cursor` to get the next page' }),
  })
  .openapi('NoteList')

const title = z.string().trim().min(1).max(200)
const body = z.string().max(10_000)

export const CreateNote = z.object({ title, body: body.default('') }).openapi('CreateNote')

export const UpdateNote = z
  .object({ title, body })
  .partial()
  .refine((value) => Object.keys(value).length > 0, 'Send at least one field')
  .openapi('UpdateNote')

export const NoteParams = z.object({ id: z.uuid().openapi({ param: { name: 'id', in: 'path' } }) })

export const ListQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.uuid().optional(),
})

/**
 * Converts a database row to the API shape.
 *
 * @param {typeof import('./note.table.js').note.$inferSelect} row
 * @returns {z.infer<typeof Note>}
 */
export const toNote = ({ id, title, body, createdAt, updatedAt }) => ({
  id,
  title,
  body,
  createdAt: createdAt.toISOString(),
  updatedAt: updatedAt.toISOString(),
})
