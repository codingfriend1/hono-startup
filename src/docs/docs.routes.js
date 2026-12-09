import { Hono } from 'hono'
import { AUTH_BASE_PATH } from '../auth/auth.js'

const SCALAR_VERSION = '1.87.1'

/** API reference UI (Scalar) for this API and the auth endpoints. */
export const docsRoutes = new Hono().get('/', (c) => {
  const sources = [
    { title: 'API', url: '/openapi.json' },
    { title: 'Auth', url: `${AUTH_BASE_PATH}/open-api/generate-schema` },
  ]
  return c.html(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>API Reference</title>
  </head>
  <body>
    <div id="app"></div>
    <script src="https://cdn.jsdelivr.net/npm/@scalar/api-reference@${SCALAR_VERSION}"></script>
    <script>Scalar.createApiReference('#app', { sources: ${JSON.stringify(sources)} })</script>
  </body>
</html>`)
})
