import { describe, expect, it } from 'vitest'
import { createTestApp } from '../../test/helpers.js'

describe('health', () => {
  it('reports that the Worker is running', async () => {
    const { request } = await createTestApp()
    const response = await request('/health')
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ status: 'ok' })
  })

  it('reports that the database is ready', async () => {
    const { request } = await createTestApp()
    const response = await request('/ready')
    expect(response.status).toBe(200)
  })
})
