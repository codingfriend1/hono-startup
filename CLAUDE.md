# Working in this repo

- Plain JavaScript with JSDoc. Every file is type checked (`npm run typecheck`); add no new errors.
- Shared server parts come from `@codingfriend1/hono-kit`. Don't copy kit code into this repo; configure it in `src/index.js`.
- Organize by feature: a feature's table, routes, and tests live in one folder under `src/`.
- One Drizzle table per `*.table.js` file, using helpers from `src/db.js`.
- Prefer `crud()` for standard routes. Write custom routes with `createRouter()` and `createRoute()` so they're validated and documented.
- Throw `problems.create()` or `problemDetails()` for errors. Never return ad hoc error JSON.
- Run `npm run check` before finishing.
