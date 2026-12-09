import { expect, it } from 'vitest'
import { setup } from '../test/setup.js'

it('is running and its database answers', async () => {
  const { request } = await setup()
  expect((await request('/health')).status).toBe(200)
  expect((await request('/ready')).status).toBe(200)
})
