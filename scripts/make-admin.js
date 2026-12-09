/**
 * Gives an existing user the admin role. For new users, add them to ADMIN_EMAILS instead.
 *
 *   npm run make-admin -- you@example.com             local D1 database
 *   npm run make-admin -- you@example.com --remote    production D1 database
 *   DATABASE_URL="postgres://..." npm run make-admin -- you@example.com    Neon
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { remote: { type: 'boolean', default: false } },
})
const email = positionals[0]?.trim().toLowerCase()
if (!email || !/^[^\s@'"]+@[^\s@'"]+$/.test(email)) {
  console.error('Usage: npm run make-admin -- you@example.com [--remote]')
  process.exit(1)
}

const usesD1 = readFileSync('wrangler.jsonc', 'utf8').includes('"d1_databases"')
const changed = usesD1 ? promoteInD1(email, values.remote ?? false) : await promoteInPostgres(email)

if (changed) {
  console.log(`${email} is now an admin. They may need to sign in again.`)
} else {
  console.error(`No user with the email ${email}. Have them sign in once, then run this again.`)
  process.exit(1)
}

/**
 * @param {string} email Checked above to contain no quotes.
 * @param {boolean} remote
 */
function promoteInD1(email, remote) {
  const output = execFileSync(
    'npx',
    [
      'wrangler',
      'd1',
      'execute',
      'DB',
      remote ? '--remote' : '--local',
      '--json',
      '--command',
      `update "user" set role = 'admin' where lower(email) = '${email}' returning id`,
    ],
    { encoding: 'utf8' },
  )
  const [result] = JSON.parse(output)
  return result.results.length > 0
}

/** @param {string} email */
async function promoteInPostgres(email) {
  if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL to your Neon connection string')
  const driver = 'pg' // installed by `npm run setup` when you pick Neon
  const { default: pg } = await import(driver)
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL })
  await client.connect()
  try {
    const result = await client.query(`update "user" set role = 'admin' where lower(email) = $1`, [
      email,
    ])
    return result.rowCount > 0
  } finally {
    await client.end()
  }
}
