# Hono Startup

A production-ready API starter for [Cloudflare Workers](https://developers.cloudflare.com/workers/), built with [Hono](https://hono.dev) in plain JavaScript. The parts come from [hono-kit](https://github.com/codingfriend1/hono-kit), so this repo holds only configuration and your features.

It reads like the Hono docs, because every part is ordinary Hono middleware or a router:

```js
// src/index.js
const app = createRouter()

app.use(requestId())
app.use(config()) // validates the env into c.var.config
app.use(logger())
app.use(secureHeaders())
app.use(cors())
app.use(bodyLimit())
app.use(database(adapter())) // D1 or Neon, picked at setup
app.use(auth(createAuth)) // your Better Auth setup in src/auth.js
app.use(auditTrail()) // records who did what
app.use('/notes/*', rateLimit())

export const routes = app
  .route('/', health())
  .route('/api/auth', auth.routes())
  .route('/notes', notes)
  .route('/api/admin', auditRoutes)
  .route('/api/admin', adminRoutes)

app.doc31('/openapi.json', ...)
app.get('/docs', apiReference())
app.route('/admin', panel) // the admin panel, from client/

app.onError(onError())
app.notFound(notFound())
```

Add your own middleware and routes anywhere, the same way the [Hono docs](https://hono.dev/docs/) show.

Out of the box:

- **One error format.** Every error is [RFC 9457 Problem Details](https://www.rfc-editor.org/rfc/rfc9457.html), including validation errors, auth errors, 404s, and crashes.
- **Passwordless auth** with [Better Auth](https://better-auth.com) at `/api/auth`: email codes, magic links, passkeys, roles, Turnstile, and rate limits.
- **Your choice of database**: Cloudflare D1 (SQLite) or Neon (Postgres through Hyperdrive), with [Drizzle ORM](https://orm.drizzle.team).
- **CRUD in one call**: validated, documented, paginated routes from a table, scoped to the signed-in user.
- **OpenAPI docs** at `/docs`, generated from your routes.
- **Typed client.** Frontends get autocomplete for every route through Hono's `hc`.
- **Production basics**: request IDs, JSON logs, security headers, CORS, body limits, edge rate limiting, and health checks.
- **Admin panel** at `/admin`: a Quasar app for managing users and reading the audit log, served by the same Worker.
- **Tests** with Vitest on a real in-memory database. No Cloudflare account needed.

## Quick start

Requires Node.js 22.13 or later.

```sh
git clone https://github.com/codingfriend1/hono-startup.git my-api
cd my-api
npm install
npm run setup              # name the project, pick D1 or Neon, create .dev.vars
npm run db:migrate:local   # D1. For Neon, follow the steps setup prints.
npm run dev
```

Open http://localhost:8787/docs. Sign-in emails (codes and magic links) print in the terminal instead of being sent.

## Project structure

```
src/
  index.js              The app: middleware, routes, docs, and error handling
  auth.js               Better Auth configuration
  db.js                 Column helpers, auth tables, and the database adapter (one line)
  notes/                Example feature
    note.table.js       Drizzle table
    notes.routes.js     Routes
    notes.test.js       Tests
  audit/                Audit log of sign-ins, admin actions, and changes
  admin/                Admin API (/api/admin), admin sign-in policy, and the /admin page
  retention/            Daily cleanup of expired data
test/setup.js           Test app on an in-memory database
client/                 Admin panel (Quasar, Vue, Pinia), an npm workspace
e2e/                    Playwright test of the admin panel against wrangler dev
drizzle/                Generated migrations
wrangler.jsonc          Cloudflare settings and bindings
```

## Adding a feature

1. Create a folder in `src`, such as `src/projects`.
2. Add a table in `project.table.js`, using the helpers from `../db.js`.
3. Add routes in `projects.routes.js`. For standard routes, use `crud(project, { ownedBy: 'userId' })`. For anything custom, use `createRouter()` and `createRoute()` (see the [hono-kit README](https://github.com/codingfriend1/hono-kit#crudtable-options)).
4. Mount the routes in `src/index.js` with `.route('/projects', projects)` in the `routes` chain.
5. Generate and apply a migration: `npm run db:generate`, then `npm run db:migrate:local`.

Roles: add `middleware: [requireRole('admin')]` to a route, or pass `auth: ['admin']` to `crud()`. Keep route chains free of `.use()`: in Hono 5, chaining after `.use()` drops the route types the client needs.

## Auth

`src/auth.js` is the whole Better Auth configuration, in plain view: email sign-in codes, magic links, passkeys, roles and bans (admin plugin), Turnstile on the forms that send email, and rate limits stored in the database. Change or add any [Better Auth option or plugin](https://www.better-auth.com/docs/reference/options) there. The kit only supplies `authDatabase(c)` (Drizzle on the request's database, for D1 or Neon), `sendEmail()`, and `auth.routes()`, which turns Better Auth's errors into Problem Details. Plugins that need their own tables, such as two-factor, need those tables added next to your features.

### The first admin

- **New accounts:** list the emails in `ADMIN_EMAILS` in `wrangler.jsonc`, such as `"ADMIN_EMAILS": "you@example.com"`. Those people get the admin role the first time they sign in.
- **Existing accounts:** run `npm run make-admin -- you@example.com` for the local database, and add `--remote` for production D1. On Neon, set `DATABASE_URL` first.

After that, admins manage people in the admin panel at `/admin`, or through Better Auth's admin endpoints, such as `/api/auth/admin/set-role`.

### What admins can do

Admins can list, view, update, ban, and delete users, set roles, and revoke sessions through `/api/auth/admin/*`. They can't impersonate users or set passwords: an admin acting as a user would look like that user in the audit log, and this app has no passwords. To help someone, view their account with `GET /api/auth/admin/get-user?id=...` and change it with `POST /api/auth/admin/update-user`. The permissions are in `roles` in `src/auth.js`.

### Turning off email sign-in for an account

Each user has an `emailSignInEnabled` flag (on by default). When it's off, email codes and magic links can't sign in to that account; passkeys still can. Requests for a code or link still answer as if one was sent, so the setting isn't revealed. A code or magic-link request sends an email without a code or link that tells the person to reply to ask for account recovery; replies go to `SUPPORT_EMAIL` (or `EMAIL_FROM` if it isn't set). To recover an account, an admin turns the flag back on (through the endpoint above, or `npm run enable-email-sign-in -- them@example.com`, adding `--remote` for production D1), and the person asks for a code again. The wording of every sign-in email is in `src/emails.js`.

- **Your own account:** `POST /api/auth/update-user` with `{ "emailSignInEnabled": false }`.
- **Someone else's (admins):** `POST /api/auth/admin/update-user` with `{ "userId": "...", "data": { "emailSignInEnabled": false } }`.

Each change is recorded in the audit log, with who made it.

### Deleting an account

People delete their own account with `POST /api/auth/delete-user` and `{ "callbackURL": "https://app.example.com/goodbye" }`. They're emailed a link that lasts 30 minutes; opening it where they're signed in deletes the account and redirects to `callbackURL`. Notes, sessions, and passkeys are deleted with it. Admins delete accounts with `POST /api/auth/admin/remove-user` and `{ "userId": "..." }`. The audit log keeps its record of what the account did.

## Audit log

Every sign-in (and failed sign-in), sign-out, email change, account deletion, and admin action is recorded in the `audit_log` table, along with every change a signed-in user makes, every request by an admin, and every request refused with 403. Each row has who did it, the user it affected, the outcome, the IP address, and the request ID. Codes, tokens, and passkey responses are never recorded. Reads of a user's own data are logged to Workers Logs as `activity`, without a database write.

Admins read the log in the admin panel, or at `GET /api/admin/audit-log`, newest first, filtered by `actorId`, `targetId`, `userId` (everything involving one person, including failed sign-ins on their email), `outcome`, `action` and `exclude` (action prefixes), `q` (email, IP address, or request ID), and `from`/`to`. Each entry is also written to Workers Logs as an `audit` line, at `warn` for failures, denials, and admin actions, so you can set alerts on them. Workers Logs keep 7 days, so for longer retention send them to storage with [Logpush](https://developers.cloudflare.com/workers/observability/logs/logpush/). The code is in `src/audit`.

## Data retention

A cron trigger in `wrangler.jsonc` runs `src/retention/purge.js` daily. It deletes expired sessions, expired sign-in codes and links, rate-limit counters unused for a day, and audit log rows older than `AUDIT_LOG_DAYS` (365 by default). D1 Time Travel keeps 30 days of history, so deleted data is fully gone 30 days later. To try it locally, run `npm run dev -- --test-scheduled` and open http://localhost:8787/__scheduled.

### Changing email

Signed-in users change their email with a code sent to the new address: `POST /api/auth/email-otp/request-email-change` with `{ "newEmail": "..." }`, then `POST /api/auth/email-otp/change-email` with `{ "newEmail": "...", "otp": "..." }`. Both need a recent sign-in (within Better Auth's `session.freshAge`, 1 day by default). Otherwise they answer 403 with the code `session-not-fresh`, and the client should have the person sign in again first.

### Adding columns to the user table

`src/db.js` replaces the kit's `user` table with one that has this app's extra columns. To add another, add it there and to `user.additionalFields` in `src/auth.js`, then run `npm run db:generate`.

## Admin panel

`client/` is the admin panel: Quasar, Vue, and Pinia in plain JavaScript, with sign-in from [better-auth-quasar](https://github.com/codingfriend1/better-auth-quasar). The Worker serves it at `/admin` from static assets, so it shares the API's origin and cookies, and its page gets a strict Content Security Policy.

- **Overview:** accounts, sign-ins, failed sign-ins, and recent admin changes.
- **Users:** search and filter by role, status, and email sign-in. Each person's panel shows their sign-in history, failed attempts on their email, passkeys, devices, and full activity, with ban, unban, role, email-code, sign-out, and delete actions.
- **Audit log:** filter by outcome, kind, date, email, IP, or request ID, and download CSV.
- **Ctrl K** finds a user from anywhere.

Admin access is stricter than a normal sign-in, and the server enforces it:

- **Passkeys only.** An admin's session must come from a passkey. An email code only lets a new admin add their first passkey. The server records how each session signed in (`session.signInMethod`).
- **Sudo mode.** Changes such as bans and role changes need a passkey sign-in from the last 15 minutes. The panel asks for the passkey again when needed and retries.
- **Passkey changes** need a recent sign-in too, and the account owner gets an email when one is added.

Run it locally with `npm run dev` in one terminal and `npm run dev:admin` in another, then open http://localhost:9000/admin/. To try it as the Worker serves it, run `npm run build:admin` and open http://localhost:8787/admin/. In production, set `ADMIN_TURNSTILE_SITE_KEY` when building so the sign-in form sends Turnstile tokens: `ADMIN_TURNSTILE_SITE_KEY=0x... npm run deploy`.

Sign-in, the account page, the Turnstile check and the sudo-mode passkey prompt come from [better-auth-quasar](https://github.com/codingfriend1/better-auth-quasar), set up in `client/src/boot/better-auth.js`. User changes go through its admin store (`useBetterAuthAdmin()`).

## Errors

Throw, don't return. Every error becomes Problem Details.

```js
import { problems, problemDetails } from '@codingfriend1/hono-kit'

throw problems.create('NOT_FOUND', { detail: `Project ${id} does not exist` })
throw problemDetails({ status: 402, detail: 'Upgrade to continue' })
```

```json
{
  "type": "/problems/not-found",
  "status": 404,
  "title": "Not Found",
  "detail": "Project 42 does not exist",
  "instance": "/projects/42",
  "code": "not-found"
}
```

## Using the client

```js
import { createClient } from '@codingfriend1/hono-kit/client'

/** @type {import('@codingfriend1/hono-kit/client').Client<import('my-api/src/index.js').AppType>} */
const api = createClient('https://api.example.com', { init: { credentials: 'include' } })

const response = await api.notes.$post({ json: { title: 'Hello' } })
if (response.ok) {
  const note = await response.json() // typed
}
```

For sign-in, use Better Auth's client with the plugins you enabled:

```js
import { createAuthClient } from 'better-auth/client'
import { emailOTPClient, magicLinkClient } from 'better-auth/client/plugins'

const auth = createAuthClient({
  baseURL: 'https://api.example.com',
  basePath: '/api/auth',
  plugins: [emailOTPClient(), magicLinkClient()],
})

await auth.signIn.magicLink({ email, callbackURL: 'https://app.example.com/home' })
```

The `callbackURL` must be on one of the `ALLOWED_ORIGINS`.

## Configuration

| Name                   | Where            | Purpose                                                            |
| ---------------------- | ---------------- | ------------------------------------------------------------------ |
| `APP_NAME`             | `wrangler.jsonc` | Shown in emails, passkey prompts, and docs                         |
| `APP_URL`              | `wrangler.jsonc` | Public URL of this API                                             |
| `ALLOWED_ORIGINS`      | `wrangler.jsonc` | Comma-separated frontend origins for CORS and auth                 |
| `ADMIN_EMAILS`         | `wrangler.jsonc` | Comma-separated emails that become admins when they first sign in  |
| `EMAIL_FROM`           | `wrangler.jsonc` | Sender address on a domain onboarded to Email Service              |
| `ENVIRONMENT`          | `wrangler.jsonc` | `development`, `test`, or `production`                             |
| `LOG_LEVEL`            | `wrangler.jsonc` | `debug`, `info`, `warn`, `error`, or `silent`                      |
| `BETTER_AUTH_SECRET`   | secret           | At least 32 random characters                                      |
| `AUDIT_LOG_DAYS`       | `wrangler.jsonc` | Days to keep audit log rows. Defaults to 365                       |
| `TURNSTILE_SECRET_KEY` | secret           | Required in production; protects the forms that send sign-in email |

Secrets live in `.dev.vars` locally and in `wrangler secret put NAME` in production. To validate more settings, use `app.use(config({ STRIPE_KEY: z.string() }))`. After changing `wrangler.jsonc`, run `npm run types`.

## Deploying

The top level of `wrangler.jsonc` is for local development. Production has its own settings in `env.production`, which keeps `ENVIRONMENT` at `production` so Turnstile is required and sign-in emails never print to logs.

1. Set production values in `env.production` in `wrangler.jsonc`, including your D1 database's id.
2. Add secrets: `npx wrangler secret put BETTER_AUTH_SECRET --env production` and `npx wrangler secret put TURNSTILE_SECRET_KEY --env production`.
3. Onboard your sending domain in **Email Service** in the Cloudflare dashboard.
4. Apply migrations: `npm run db:migrate:remote` (D1) or `DATABASE_URL=... npm run db:migrate` (Neon).
5. `npm run deploy`. This deploys `env.production` as the Worker `hono-startup-production`.

### Keeping your settings private

`wrangler.jsonc` holds example values, so you can keep this repository public. Put your own in files Git ignores:

- **Local settings:** add them to `.dev.vars`. In `npm run dev`, its values override `vars` with the same name, such as `APP_NAME`, `EMAIL_FROM`, `ALLOWED_ORIGINS` or `ADMIN_EMAILS`. It's never deployed.
- **Production settings:** bindings such as the D1 `database_id` can't go in `.dev.vars`. Copy `wrangler.jsonc` to `wrangler.private.jsonc` and fill in `env.production` there. Then use the `:private` scripts: `npm run db:migrate:remote:private` and `npm run deploy:private` (and `npm run dev:private` to run locally with that file).

## Scripts

| Script                                  | Does                                         |
| --------------------------------------- | -------------------------------------------- |
| `npm run dev`                           | Local server with live reload                |
| `npm test`                              | Run server and admin panel unit tests        |
| `npm run test:e2e`                      | Playwright test of the admin panel           |
| `npm run dev:admin`                     | Admin panel with hot reload on port 9000     |
| `npm run build:admin`                   | Build the admin panel into `client/dist`     |
| `npm run check`                         | Lint, type check, and test                   |
| `npm run format`                        | Format with Prettier                         |
| `npm run db:generate`                   | Create a migration from table changes        |
| `npm run make-admin -- email`           | Give an existing user the admin role         |
| `npm run enable-email-sign-in -- email` | Turn email sign-in back on for a user        |
| `npm run types`                         | Regenerate `Env` types from `wrangler.jsonc` |
| `npm run deploy`                        | Build the admin panel and deploy production  |
| `npm run deploy:private`                | Same, using `wrangler.private.jsonc`         |

## Adding more later

Each is a binding in `wrangler.jsonc` and a few lines of code:

- **File storage**: [R2](https://developers.cloudflare.com/r2/api/workers/workers-api-usage/).
- **Background jobs**: [Queues](https://developers.cloudflare.com/queues/) and more [Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/). Add `queue` and `scheduled` handlers next to `fetch` in the default export of `src/index.js`.
- **Payments**: RevenueCat webhooks as a new feature folder.

## License

[MIT](LICENSE)
