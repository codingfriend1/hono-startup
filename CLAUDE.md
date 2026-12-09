# Working in this repo

- Plain JavaScript with JSDoc. Every file is type checked (`npm run typecheck`); add no new errors.
- Organize by feature: a feature's table, schemas, routes, and tests live in one folder under `src/`.
- One Drizzle table per `*.table.js` file, built from `src/db/columns.js` helpers. Register it in `src/db/schema.js`.
- Declare routes with `createRoute()` on a `createRouter()` router so they are validated and documented.
- Throw errors from `src/errors.js` (`problems.create` or `problemDetails`). Never return ad hoc error JSON.
- Validate every input with Zod. Log with `c.var.logger`, passing fields as an object.
- Run `npm run check` before finishing.
