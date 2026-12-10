import { describe, expect, it } from 'vitest'
import { setup } from '../../test/setup.js'

/** Stands in for Cloudflare's static assets: the panel's page and one icon. */
const ASSETS = {
  /** @param {Request | string} request */
  async fetch(request) {
    const { pathname } = new URL(typeof request === 'string' ? request : request.url)
    if (pathname === '/admin/') {
      return new Response('<!doctype html><title>Admin</title>', {
        headers: { 'content-type': 'text/html' },
      })
    }
    if (pathname === '/admin/favicon.svg') {
      return new Response('<svg/>', { headers: { 'content-type': 'image/svg+xml' } })
    }
    return new Response('Not found', { status: 404 })
  },
}

describe('admin panel', () => {
  it('redirects /admin to /admin/', async () => {
    const { request } = await setup({ ASSETS })
    const response = await request('/admin')
    expect(response.status).toBe(308)
    expect(response.headers.get('location')).toBe('/admin/')
  })

  it("serves the panel's page for its own routes, never cached, with a strict policy", async () => {
    const { request } = await setup({ ASSETS })
    const response = await request('/admin/users/abc')
    expect(response.status).toBe(200)
    expect(await response.text()).toContain('<title>Admin</title>')
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(response.headers.get('x-robots-tag')).toBe('noindex')
    expect(response.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
  })

  it('serves real files as they are', async () => {
    const { request } = await setup({ ASSETS })
    const response = await request('/admin/favicon.svg')
    expect(response.headers.get('content-type')).toBe('image/svg+xml')
  })

  it('says how to build the panel when it is missing', async () => {
    const { request } = await setup()
    const response = await request('/admin/')
    expect(response.status).toBe(404)
    expect(await response.text()).toContain('npm run build:admin')
  })
})
