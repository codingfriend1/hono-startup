import { requestId } from 'hono/request-id'
import { secureHeaders } from 'hono/secure-headers'
import {
  createRouter,
  config,
  logger,
  cors,
  bodyLimit,
  database,
  auth,
  rateLimit,
  health,
  apiReference,
  onError,
  notFound,
} from '@codingfriend1/hono-kit'
import { settings } from './settings.js'
import { createAuth } from './auth.js'
import { adapter } from './db.js'
import { relations } from './relations.js'
import { notes } from './notes/notes.routes.js'
import { auditTrail } from './audit/audit.js'
import { auditRoutes } from './audit/audit.routes.js'
import { adminRoutes } from './admin/admin.routes.js'
import { accountRoutes } from './account/account.routes.js'
import { accessReviewRoutes } from './admin/access-review.routes.js'
import { healthRoutes } from './health/health.routes.js'
import { panel } from './admin/panel.js'
import { runDaily } from './jobs/daily.js'

const app = createRouter()

app.use(requestId())
app.use(config(settings)) // checks every setting in src/settings.js into c.var.config
app.use(logger())
app.use(secureHeaders())
app.use(cors())
app.use(bodyLimit())
app.use(database(adapter({ relations }))) // c.var.db, with relational queries
app.use(auth(createAuth)) // your Better Auth setup in auth.js
app.use(auditTrail()) // records who did what; see src/audit
app.use('/notes/*', rateLimit())
app.use('/api/account/*', rateLimit())
app.use('/api/admin/*', rateLimit())

// Chained so the `hc` client gets each route's types.
export const routes = app
  .route('/', health())
  .route('/api/auth', auth.routes())
  .route('/notes', notes)
  .route('/api/account', accountRoutes)
  .route('/api/admin', auditRoutes)
  .route('/api/admin', adminRoutes)
  .route('/api/admin', accessReviewRoutes)
  .route('/api/admin', healthRoutes)

app.doc31('/openapi.json', (c) => ({
  openapi: '3.1.0',
  info: { title: c.var.config.APP_NAME, version: '1.0.0' },
}))
app.get('/docs', apiReference())
app.route('/admin', panel) // the admin panel's pages, built from client/

app.onError(onError())
app.notFound(notFound())

// The Worker: requests go to the app, and the daily cron trigger runs src/jobs/daily.js.
export default {
  fetch: app.fetch,
  /** @type {ExportedHandlerScheduledHandler<Env>} */
  scheduled: (_controller, env, ctx) => ctx.waitUntil(runDaily(env)),
}

export { app }

/** Route types for the `hc` client. */
/** @typedef {typeof routes} AppType */
