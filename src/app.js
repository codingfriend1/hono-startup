import { bodyLimit } from 'hono/body-limit'
import { cors } from 'hono/cors'
import { requestId } from 'hono/request-id'
import { secureHeaders } from 'hono/secure-headers'
import { createMiddleware } from 'hono/factory'
import { authRoutes } from './auth/auth.routes.js'
import { getConfig } from './config.js'
import { createDb as defaultCreateDb } from './db/client.js'
import { docsRoutes } from './docs/docs.routes.js'
import { errorHandler, notFoundHandler, problems } from './errors.js'
import { healthRoutes } from './health/health.routes.js'
import { requestLogger } from './logger.js'
import { notesRoutes } from './notes/notes.routes.js'
import { rateLimit } from './rate-limit.js'
import { createRouter } from './router.js'

/**
 * @typedef {object} AppDeps
 * @property {typeof defaultCreateDb} [createDb] Swap the database, for example in tests.
 */

/**
 * Builds the app. Middleware runs top to bottom; features are mounted at the end.
 *
 * @param {AppDeps} [deps]
 */
export function createApp({ createDb = defaultCreateDb } = {}) {
  const app = createRouter()

  app.onError(errorHandler)
  app.notFound(notFoundHandler)

  app.use(requestId())
  app.use(requestLogger())
  app.use(secureHeaders())
  app.use((c, next) =>
    cors({ origin: getConfig(c.env).ALLOWED_ORIGINS, credentials: true })(c, next),
  )
  app.use(
    bodyLimit({
      maxSize: 1024 * 1024,
      onError: () => {
        throw problems.create('PAYLOAD_TOO_LARGE', {
          detail: 'The request body is larger than 1 MB',
        })
      },
    }),
  )

  // One database connection per request, released when the response is done.
  app.use(
    createMiddleware(async (c, next) => {
      const { db, close } = await createDb(c.env)
      c.set('db', db)
      try {
        await next()
      } finally {
        await close()
      }
    }),
  )

  app.use('/notes/*', rateLimit)

  app.openAPIRegistry.registerComponent('securitySchemes', 'session', {
    type: 'apiKey',
    in: 'cookie',
    name: 'better-auth.session_token',
    description: 'Session cookie set by signing in through /auth',
  })
  app.use('/openapi.json', docsGuard)
  app.use('/docs', docsGuard)
  app.doc31('/openapi.json', (c) => ({
    openapi: '3.1.0',
    info: { title: getConfig(c.env).APP_NAME, version: '1.0.0' },
  }))

  return app
    .route('/', healthRoutes)
    .route('/auth', authRoutes)
    .route('/notes', notesRoutes)
    .route('/docs', docsRoutes)
}

/** Hides the API docs when DOCS_ENABLED is false. */
const docsGuard = createMiddleware(async (c, next) => {
  if (!getConfig(c.env).DOCS_ENABLED) return notFoundHandler()
  await next()
})

/** Type for the `hc` client: `hc<AppType>(url)`. */
/** @typedef {ReturnType<typeof createApp>} AppType */
