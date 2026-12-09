# Hono Startup

A production-ready API starter for [Cloudflare Workers](https://developers.cloudflare.com/workers/), built with [Hono](https://hono.dev) in plain JavaScript. Clone it, run one setup command, and start writing features.

- **Plain JavaScript** with JSDoc types checked by TypeScript (`checkJs`). No build step for types.
- **One error format.** Every error is [RFC 9457 Problem Details](https://www.rfc-editor.org/rfc/rfc9457.html), including validation errors, auth errors, 404s and crashes.
- **Passwordless auth** with [Better Auth](https://better-auth.com): email one-time codes and passkeys, Turnstile, and rate limits.
- **Your choice of database**: Cloudflare D1 (SQLite) or Neon (Postgres through Hyperdrive), with [Drizzle ORM](https://orm.drizzle.team).
- **OpenAPI docs** generated from your route definitions, with an interactive reference at `/docs`.
- **Typed client.** Frontends get autocomplete for every route through Hono's `hc`.
- **Tested** with Vitest against a real in-memory database. No mocks, no Cloudflare account needed.

## Quick start

Requires Node.js 22.13 or later.

```sh
git clone https://github.com/codingfriend1/hono-startup.git my-api
cd my-api
npm install
npm run setup        # pick D1 or Neon, name the project, create .dev.vars
npm run db:migrate:local   # D1 only. For Neon, see the steps setup prints.
npm run dev
```

Open http://localhost:8787/docs for the API reference. Sign-in codes are printed in the terminal instead of being emailed.

## What's included

| Concern                | How                                                                                                                                                                                                    |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Routing and validation | [`@hono/zod-openapi`](https://github.com/honojs/middleware/tree/main/packages/zod-openapi): each route declares its input and output with Zod, which validates requests and generates the OpenAPI spec |
| Errors                 | [`hono-problem-details`](https://github.com/paveg/hono-problem-details) for every error response                                                                                                       |
| Logging                | [`@hono/structured-logger`](https://github.com/honojs/middleware/tree/main/packages/structured-logger): one JSON line per request, tied to a request ID, ready for Workers Logs                        |
| Configuration          | Env vars validated with Zod on first use. A missing secret fails loudly with a clear message                                                                                                           |
| Security               | Secure headers, a CORS allowlist, a 1 MB body limit, and edge rate limiting                                                                                                                            |
| Auth                   | Better Auth with email OTP, passkeys, Turnstile, and database-backed rate limits                                                                                                                       |
| Database               | Drizzle ORM with D1 or Neon. Time-sortable UUID v7 IDs. Migrations with Drizzle Kit                                                                                                                    |
| Email                  | A `sendEmail()` helper on Cloudflare Email Service                                                                                                                                                     |
| Health                 | `/health` (the Worker runs) and `/ready` (the database answers)                                                                                                                                        |
| Quality                | ESLint, Prettier, type checks, Vitest, and a GitHub Actions workflow running all four                                                                                                                  |

## Project structure

Code is organized by feature. Each folder holds that feature's routes, tables, schemas, and tests.

```
src/
  index.js            Worker entry point
  app.js              Middleware order and feature mounting
  config.js           Env validation
  logger.js           JSON logger and request logging
  errors.js           Problem types and error handlers
  router.js           createRouter() and the request context types
  rate-limit.js       Edge rate limiting
  client.js           Typed API client for frontends
  db/                 Database client, column helpers, and the table index
  auth/               Better Auth setup, auth routes, requireAuth, and auth tables
  email/              sendEmail() and email templates
  health/             /health and /ready
  notes/              Example feature: CRUD with pagination
  docs/               API reference page
test/                 Test app and test database
drizzle/              Generated migrations
```

## Adding a feature

Copy `src/notes` and rename it. A feature usually has four files:

1. **`thing.table.js`**: the Drizzle table, built from the helpers in `src/db/columns.js` so it works on D1 and Neon. Add it to `src/db/schema.js`.
2. **`thing.schema.js`**: Zod schemas for requests and responses.
3. **`things.routes.js`**: routes from `createRouter()`, declared with `createRoute()`.
4. **`things.test.js`**: tests using `createTestApp()`.

Then mount the routes in `src/app.js` and generate a migration:

```sh
npm run db:generate
npm run db:migrate:local
```

## Errors

Throw, don't return. The error handler turns everything into Problem Details.

```js
import { problems, problemDetails } from '../errors.js'

throw problems.create('NOT_FOUND', { detail: `Thing ${id} does not exist` })
throw problemDetails({ status: 402, detail: 'Upgrade to continue' })
```

```json
{
  "type": "/problems/not-found",
  "status": 404,
  "title": "Not Found",
  "detail": "Thing 42 does not exist",
  "instance": "/things/42",
  "code": "not-found"
}
```

Add problem types your API defines to the registry in `src/errors.js`. Invalid input returns a 422 with an `errors` array of `{ field, message, code }`. Unexpected errors return a generic 500, and the details go to the logs only.

## Using the client

```js
import { createClient } from 'my-api/src/client.js'

const api = createClient('https://api.example.com', { init: { credentials: 'include' } })
const response = await api.notes.$post({ json: { title: 'Hello' } })
if (response.ok) {
  const note = await response.json() // typed
}
```

For auth, use Better Auth's client (`better-auth/client`) with `baseURL` set to your API and `basePath: '/auth'`.

## Configuration

| Name                   | Where            | Purpose                                                |
| ---------------------- | ---------------- | ------------------------------------------------------ |
| `APP_NAME`             | `wrangler.jsonc` | Shown in emails, passkey prompts, and docs             |
| `APP_URL`              | `wrangler.jsonc` | Public URL of this API                                 |
| `ALLOWED_ORIGINS`      | `wrangler.jsonc` | Comma-separated frontend origins for CORS and auth     |
| `EMAIL_FROM`           | `wrangler.jsonc` | Sender address on a domain onboarded to Email Service  |
| `ENVIRONMENT`          | `wrangler.jsonc` | `development`, `test`, or `production`                 |
| `LOG_LEVEL`            | `wrangler.jsonc` | `debug`, `info`, `warn`, `error`, or `silent`          |
| `DOCS_ENABLED`         | `wrangler.jsonc` | Serve `/docs` and `/openapi.json`                      |
| `BETTER_AUTH_SECRET`   | secret           | At least 32 random characters                          |
| `TURNSTILE_SECRET_KEY` | secret           | Required in production; protects the sign-in code form |

Secrets live in `.dev.vars` locally and in `wrangler secret put NAME` in production. After changing `wrangler.jsonc`, run `npm run types`.

## Deploying

1. Set production values in `wrangler.jsonc` (or a `production` environment block).
2. Add secrets: `npx wrangler secret put BETTER_AUTH_SECRET` and `npx wrangler secret put TURNSTILE_SECRET_KEY`.
3. Onboard your sending domain in **Email Service** in the Cloudflare dashboard.
4. Apply migrations: `npm run db:migrate:remote` (D1) or `DATABASE_URL=... npm run db:migrate` (Neon).
5. `npm run deploy`.

## Scripts

| Script                | Does                                         |
| --------------------- | -------------------------------------------- |
| `npm run dev`         | Local server with live reload                |
| `npm test`            | Run tests                                    |
| `npm run check`       | Lint, type check, and test                   |
| `npm run format`      | Format with Prettier                         |
| `npm run db:generate` | Create a migration from table changes        |
| `npm run types`       | Regenerate `Env` types from `wrangler.jsonc` |
| `npm run deploy`      | Deploy to Cloudflare                         |

## Adding more later

These are left out to keep the starter small. Each one is a binding in `wrangler.jsonc` and a few lines of code:

- **File storage**: [R2](https://developers.cloudflare.com/r2/api/workers/workers-api-usage/) with an `r2_buckets` binding.
- **Background jobs**: [Queues](https://developers.cloudflare.com/queues/) for "do this later" and [Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/) for schedules. Export `queue` and `scheduled` handlers next to `fetch` in `src/index.js`.
- **Payments**: RevenueCat webhooks as a new feature folder.

## License

[MIT](LICENSE)
