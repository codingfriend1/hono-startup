/**
 * Every route in the API docs is checked here, so a new route can't ship without a sign-in
 * check by mistake. A route that should be public goes in PUBLIC, on purpose.
 */
import { describe, expect, it } from 'vitest'
import { app } from './index.js'
import { setup } from '../test/setup.js'

/** Routes anyone may call. */
const PUBLIC = ['GET /health', 'GET /ready']

const doc = app.getOpenAPI31Document({ openapi: '3.1.0', info: { title: 'test', version: '1' } })
const routes = Object.entries(doc.paths ?? {}).flatMap(([path, operations]) =>
  Object.keys(operations ?? {}).map((method) => ({
    name: `${method.toUpperCase()} ${path}`,
    method: method.toUpperCase(),
    url: path.replaceAll(/\{[^}]+\}/g, 'some-id'),
  })),
)
/**
 * @param {(url: string, init?: RequestInit) => Promise<Response> | Response} request
 * @param {string} method
 * @param {string} url
 * @param {string} [cookie]
 */
const call = (request, method, url, cookie) =>
  request(url, {
    method,
    headers: { 'content-type': 'application/json', ...(cookie && { cookie }) },
    ...(method === 'GET' || method === 'DELETE' ? {} : { body: '{}' }),
  })

describe('every route', () => {
  it('is listed in the API docs', () => {
    expect(routes.length).toBeGreaterThan(10)
  })

  it.each(routes.filter((route) => !PUBLIC.includes(route.name)))(
    '$name needs sign-in',
    async ({ method, url }) => {
      const { request } = await setup()
      expect((await call(request, method, url)).status).toBe(401)
    },
  )

  it.each(routes.filter((route) => route.url.startsWith('/api/admin/')))(
    '$name is for staff only',
    async ({ method, url }) => {
      const { request, signIn } = await setup()
      const cookie = await signIn('someone@example.com')
      expect((await call(request, method, url, cookie)).status).toBe(403)
    },
  )
})
