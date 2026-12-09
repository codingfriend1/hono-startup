import { describe, expect, it } from 'vitest'
import assert from 'node:assert/strict'
import { createClient } from '../client.js'
import { createTestApp } from '../../test/helpers.js'

/** A typed `hc` client wired to the test app, the same way a frontend would use it. */
async function setup(email = 'user@example.com') {
  const test = await createTestApp()
  const cookie = await test.signIn(email)
  const client = createClient('http://localhost', {
    headers: { cookie, origin: 'http://localhost' },
    fetch: (
      /** @type {string | URL | Request} */ input,
      /** @type {RequestInit | undefined} */ init,
    ) => test.app.request(input, init, test.env),
  })
  return { ...test, client, cookie }
}

describe('notes', () => {
  it('requires sign-in', async () => {
    const { request } = await createTestApp()
    const response = await request('/notes')
    expect(response.status).toBe(401)
    expect(await response.json()).toMatchObject({ code: 'unauthorized' })
  })

  it('creates, reads, updates, and deletes a note', async () => {
    const { client } = await setup()

    const created = await client.notes.$post({ json: { title: 'First', body: 'Hello' } })
    assert(created.status === 201)
    const note = await created.json()
    expect(note).toMatchObject({ title: 'First', body: 'Hello' })

    const fetched = await client.notes[':id'].$get({ param: { id: note.id } })
    assert(fetched.status === 200)
    expect(await fetched.json()).toEqual(note)

    const updated = await client.notes[':id'].$patch({
      param: { id: note.id },
      json: { title: 'Renamed' },
    })
    assert(updated.status === 200)
    expect(await updated.json()).toMatchObject({ title: 'Renamed', body: 'Hello' })

    const deleted = await client.notes[':id'].$delete({ param: { id: note.id } })
    expect(deleted.status).toBe(204)

    const missing = await client.notes[':id'].$get({ param: { id: note.id } })
    expect(missing.status).toBe(404)
  })

  it('pages through notes with a cursor', async () => {
    const { client } = await setup()
    for (const title of ['a', 'b', 'c']) await client.notes.$post({ json: { title } })

    const page1 = await client.notes.$get({ query: { limit: '2' } })
    assert(page1.status === 200)
    const first = await page1.json()
    expect(first.items.map((n) => n.title)).toEqual(['a', 'b'])
    assert(first.nextCursor)

    const page2 = await client.notes.$get({ query: { limit: '2', cursor: first.nextCursor } })
    assert(page2.status === 200)
    const second = await page2.json()
    expect(second.items.map((n) => n.title)).toEqual(['c'])
    expect(second.nextCursor).toBeNull()
  })

  it("hides other users' notes", async () => {
    const { client, signIn, request } = await setup()
    const created = await client.notes.$post({ json: { title: 'Private' } })
    assert(created.status === 201)
    const note = await created.json()

    const otherCookie = await signIn('other@example.com')
    const response = await request(`/notes/${note.id}`, { headers: { cookie: otherCookie } })
    expect(response.status).toBe(404)
  })

  it('returns invalid input as a 422 problem with field errors', async () => {
    const { client } = await setup()
    const response = await client.notes.$post({ json: { title: '' } })
    expect(response.status).toBe(422)
    expect(await response.json()).toMatchObject({
      status: 422,
      errors: [expect.objectContaining({ field: 'title' })],
    })
  })
})
