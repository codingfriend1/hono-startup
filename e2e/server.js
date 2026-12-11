/**
 * Starts the API with the built admin panel for the browser tests, on a fresh local
 * database, and writes its output to e2e/.state/server.log so tests can read the sign-in
 * codes it prints. Playwright runs this (see playwright.config.js).
 */
import { execSync, spawn } from 'node:child_process'
import { createWriteStream, existsSync, mkdirSync, rmSync } from 'node:fs'

export const PORT = 8799
const state = new URL('./.state/', import.meta.url).pathname
rmSync(state, { recursive: true, force: true })
mkdirSync(state, { recursive: true })

if (!existsSync('client/dist/public/admin/index.html')) {
  execSync('npm run build:admin', { stdio: 'inherit' })
}
execSync(
  `npx wrangler d1 migrations apply DB --config wrangler.jsonc --local --persist-to ${state}`,
  { stdio: 'ignore' },
)

const vars = {
  // `test` turns off Better Auth's rate limits, which a quick test run would hit.
  ENVIRONMENT: 'test',
  APP_URL: `http://localhost:${PORT}`,
  ADMIN_EMAILS: 'admin@example.com',
  BETTER_AUTH_SECRET: 'e2e-secret-that-is-at-least-32-characters-long',
}
const log = createWriteStream(`${state}server.log`)
const server = spawn(
  'npx',
  [
    'wrangler',
    'dev',
    '--config',
    'wrangler.jsonc',
    '--port',
    String(PORT),
    '--persist-to',
    state,
    ...Object.entries(vars).flatMap(([name, value]) => ['--var', `${name}:${value}`]),
  ],
  { stdio: ['ignore', 'pipe', 'pipe'] },
)
server.stdout.pipe(log)
server.stderr.pipe(log)
process.on('SIGTERM', () => server.kill())
process.on('SIGINT', () => server.kill())
