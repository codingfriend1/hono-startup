/**
 * One-time project setup. Picks the database, names the project, and creates .dev.vars.
 * Removes itself when done.
 *
 *   npm run setup
 *   npm run setup -- --db neon --name my-api
 */
import { execSync } from 'node:child_process'
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline/promises'
import { parseArgs } from 'node:util'

const { values } = parseArgs({ options: { db: { type: 'string' }, name: { type: 'string' } } })
const prompt = createInterface({ input: process.stdin, output: process.stdout })

const name =
  values.name ||
  (await prompt.question('Project name (my-api): '))
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-') ||
  'my-api'
const db =
  values.db ||
  (await prompt.question('Database: d1 (SQLite) or neon (Postgres)? (d1): '))
    .trim()
    .toLowerCase() ||
  'd1'
prompt.close()

if (!['d1', 'neon'].includes(db)) {
  console.error(`Unknown database "${db}". Use d1 or neon.`)
  process.exit(1)
}

/** @param {string} command */
const run = (command) => execSync(command, { stdio: 'inherit' })
/** @param {string} file @param {(text: string) => string} change */
const edit = (file, change) => writeFileSync(file, change(readFileSync(file, 'utf8')))

const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
pkg.name = name
delete pkg.scripts.setup

edit('wrangler.jsonc', (text) => {
  text = text.replaceAll('"hono-startup"', `"${name}"`)
  if (db === 'neon') {
    text = text.replace(
      /\/\/ database:start[\s\S]*\/\/ database:end\n/,
      `// Hyperdrive config for your Neon database: wrangler hyperdrive create ${name} --connection-string="postgres://..."
  "hyperdrive": [
    {
      "binding": "HYPERDRIVE",
      "id": "00000000000000000000000000000000",
      // Used by \`wrangler dev\`. Point it at a local Postgres or a Neon dev branch.
      "localConnectionString": "postgres://postgres:postgres@localhost:5432/${name}",
    },
  ],
`,
    )
  }
  return text.replace(/ *\/\/ database:(start|end)\n/g, '')
})

if (db === 'neon') {
  cpSync('setup/neon', '.', { recursive: true })
  delete pkg.scripts['db:migrate:local']
  delete pkg.scripts['db:migrate:remote']
  pkg.scripts['db:migrate'] = 'drizzle-kit migrate'
}
writeFileSync('package.json', `${JSON.stringify(pkg, null, 2)}\n`)

if (db === 'neon') {
  run('npm install pg')
  run('npm install --save-dev @electric-sql/pglite @types/pg')
  rmSync('drizzle', { recursive: true, force: true })
  run('npx drizzle-kit generate --name init')
}

if (!existsSync('.dev.vars')) {
  const secret = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64')
  writeFileSync(
    '.dev.vars',
    readFileSync('.dev.vars.example', 'utf8').replace(
      /^BETTER_AUTH_SECRET=.*$/m,
      `BETTER_AUTH_SECRET=${secret}`,
    ),
  )
}

rmSync('setup', { recursive: true, force: true })
rmSync('scripts/setup.js')
if (readdirSync('scripts').length === 0) rmSync('scripts', { recursive: true })
run('npx wrangler types --strict-vars=false')
run('npx prettier --write . --log-level warn')

console.log(`
Done. ${name} uses ${db === 'd1' ? 'Cloudflare D1' : 'Neon through Hyperdrive'}.

Next steps:
${
  db === 'd1'
    ? `  1. npx wrangler d1 create ${name}   (paste the id into wrangler.jsonc)
  2. npm run db:migrate:local
  3. npm run dev`
    : `  1. Create a Neon project and copy its connection string
  2. npx wrangler hyperdrive create ${name} --connection-string="postgres://..."   (paste the id into wrangler.jsonc)
  3. DATABASE_URL="postgres://..." npm run db:migrate
  4. npm run dev`
}
`)
