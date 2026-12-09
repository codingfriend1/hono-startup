import assert from 'node:assert/strict'
import { describe, expect, it } from 'vitest'
import { createClient } from '@codingfriend1/hono-kit/client'
import { setup } from '../../test/setup.js'

/** Signs in and returns a typed client, used the same way a frontend would. */
async function signedIn(email = 'user@example.com') {
  const test = await setup()
  const cookie = await test.signIn(email)
  /** @type {import('@codingfriend1/hono-kit/client').Client<import('../index.js').AppType>} */
  const api = createClient('http://localhost', {
    headers: { cookie, origin: 'http://localhost' },
    fetch: test.fetch,
  })
  return { ...test, api }
}

describe('notes', () => {
  it('requires sign-in', async () => {
    const { request } = await setup()
    expect((await request('/notes')).status).toBe(401)
  })

  it('creates, reads, updates, and deletes a note', async () => {
    const { api } = await signedIn()

    const created = await api.notes.$post({ json: { title: 'First', body: 'Hello' } })
    assert(created.status === 201)
    const note = await created.json()

    const updated = await api.notes[':id'].$patch({
      param: { id: note.id },
      json: { title: 'Renamed' },
    })
    assert(updated.status === 200)
    expect(await updated.json()).toMatchObject({ title: 'Renamed', body: 'Hello' })

    expect((await api.notes[':id'].$delete({ param: { id: note.id } })).status).toBe(204)
    expect((await api.notes[':id'].$get({ param: { id: note.id } })).status).toBe(404)
  })

  it("hides other users' notes", async () => {
    const { api, request, signIn } = await signedIn()
    const created = await api.notes.$post({ json: { title: 'Private' } })
    assert(created.status === 201)
    const { id } = await created.json()

    const other = await signIn('other@example.com')
    expect((await request(`/notes/${id}`, { headers: { cookie: other } })).status).toBe(404)
  })

  it('rejects an empty title with a 422 problem', async () => {
    const { api } = await signedIn()
    const response = await api.notes.$post({ json: { title: '' } })
    expect(response.status).toBe(422)
    expect(await response.json()).toMatchObject({
      errors: [expect.objectContaining({ field: 'title' })],
    })
  })
})
