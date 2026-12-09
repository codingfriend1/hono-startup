# Working in this repo

- Plain JavaScript with JSDoc. Every file is type checked (`npm run typecheck`); add no new errors.
- Shared server parts come from `@codingfriend1/hono-kit`. Don't copy kit code into this repo. Assemble it in `src/index.js` the way the Hono docs do (`app.use`, `app.route`).
- Better Auth is configured in `src/auth.js`. Change auth there, not in the kit.
- Organize by feature: a feature's table, routes, and tests live in one folder under `src/`.
- One Drizzle table per `*.table.js` file, using helpers from `src/db.js`.
- Prefer `crud()` for standard routes. Write custom routes with `createRouter()` and `createRoute()` so they're validated and documented. Chain `.route()` and `.openapi()` without `.use()` in between, so `hc` keeps the route types.
- Throw `problems.create()` or `problemDetails()` for errors. Never return ad hoc error JSON.
- Run `npm run check` before finishing.
