/**
 * Serves the admin panel (client/) at /admin from the Worker's static assets.
 *
 * Cloudflare serves the panel's hashed files under /admin/assets directly (see
 * `run_worker_first` in wrangler.jsonc). Everything else under /admin comes here: a real
 * file if there is one, otherwise the panel's index.html, so its own routes such as
 * /admin/users work on reload. The page gets a strict Content Security Policy and is never
 * cached, so a deploy takes effect at once.
 */
import { Hono } from 'hono'
import { problems } from '@codingfriend1/hono-kit'

/** Only the panel's own files, the API on this origin, and Turnstile for email codes. */
const CSP = [
  "default-src 'self'",
  "script-src 'self' https://challenges.cloudflare.com",
  "style-src 'self' 'unsafe-inline'", // Quasar sets inline styles
  "img-src 'self' data:",
  "font-src 'self' data:",
  "connect-src 'self'",
  'frame-src https://challenges.cloudflare.com',
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ')

/** @param {any} env */
function assetsOf(env) {
  if (!env.ASSETS) {
    throw problems.create('NOT_FOUND', {
      detail: 'The admin panel is not built. Run `npm run build:admin`.',
    })
  }
  return /** @type {{ fetch: (request: Request | string) => Promise<Response> }} */ (env.ASSETS)
}

export const panel = new Hono()
  .get('/', (c) => c.redirect('/admin/', 308))
  .get('/*', async (c) => {
    const assets = assetsOf(c.env)
    const file = await assets.fetch(c.req.raw)
    if (file.ok && !file.headers.get('content-type')?.includes('text/html')) {
      return new Response(file.body, file) // a copy, so later middleware can add headers
    }
    const page = await assets.fetch(new URL('/admin/', c.req.url).toString())
    if (!page.ok) throw problems.create('NOT_FOUND', { detail: 'The admin panel is missing' })
    const response = new Response(page.body, page)
    response.headers.set('content-security-policy', CSP)
    response.headers.set('cache-control', 'no-store')
    response.headers.set('x-robots-tag', 'noindex')
    return response
  })
