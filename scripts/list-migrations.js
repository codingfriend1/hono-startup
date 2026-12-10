/**
 * Writes src/health/migrations.js: the migrations in drizzle/, so the health page can tell
 * which ones the database hasn't applied yet. `npm run db:generate` runs it, and a test
 * fails if it's out of date.
 */
import { readdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

const root = dirname(import.meta.dirname)

export const migrationNames = () =>
  readdirSync(`${root}/drizzle`, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()

export const render = (/** @type {string[]} */ names) =>
  `// Written by scripts/list-migrations.js. Run \`npm run db:generate\` instead of editing.\n\n/** Migrations in drizzle/, oldest first. */\nexport const MIGRATIONS = [\n${names.map((name) => `  '${name}',\n`).join('')}]\n`

if (import.meta.url === `file://${process.argv[1]}`) {
  writeFileSync(`${root}/src/health/migrations.js`, render(migrationNames()))
}
