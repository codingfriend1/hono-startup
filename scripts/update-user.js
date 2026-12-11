/**
 * Shared by the scripts that change one user by email from the command line, such as
 * make-admin.js. Reads the email and --remote from the arguments, then updates the local or
 * production D1 database, or Neon when DATABASE_URL is set up instead of D1.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'

/**
 * Sets one column for the user with the email given on the command line, then prints
 * `done` or exits with an error if there's no such user.
 *
 * @param {{ script: string, column: string, value: string | boolean, done: string }} change
 *   `column` and `value` come from the script, never from the command line. `done` may
 *   contain `{email}`.
 */
export async function updateUserFromArgs({ script, column, value, done }) {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      remote: { type: 'boolean', default: false },
      config: { type: 'string', default: 'wrangler.jsonc' },
    },
  })
  const email = positionals[0]?.trim().toLowerCase()
  if (!email || !/^[^\s@'"]+@[^\s@'"]+$/.test(email)) {
    console.error(
      `Usage: npm run ${script} -- you@example.com [--remote] [--config wrangler.private.jsonc]`,
    )
    process.exit(1)
  }

  const usesD1 = readFileSync(values.config ?? 'wrangler.jsonc', 'utf8').includes('"d1_databases"')
  const changed = usesD1
    ? updateInD1(email, column, value, values.remote ?? false, values.config ?? 'wrangler.jsonc')
    : await updateInPostgres(email, column, value)

  if (changed) {
    console.log(done.replace('{email}', email))
  } else {
    console.error(`No user with the email ${email}. Have them sign in once, then run this again.`)
    process.exit(1)
  }
}

/**
 * @param {string} email Checked to contain no quotes.
 * @param {string} column
 * @param {string | boolean} value
 * @param {boolean} remote
 * @param {string} config The Wrangler config, such as wrangler.private.jsonc.
 */
function updateInD1(email, column, value, remote, config) {
  // SQLite stores booleans as 1 and 0. Strings come from the script, not the user.
  const literal = typeof value === 'boolean' ? Number(value) : `'${value}'`
  const output = execFileSync(
    'npx',
    [
      'wrangler',
      'd1',
      'execute',
      'DB',
      '--config',
      config,
      ...(remote ? ['--remote', '--env', 'production'] : ['--local']),
      '--json',
      '--command',
      `update "user" set "${column}" = ${literal} where lower(email) = '${email}' returning id`,
    ],
    { encoding: 'utf8' },
  )
  const [result] = JSON.parse(output)
  return result.results.length > 0
}

/**
 * @param {string} email
 * @param {string} column
 * @param {string | boolean} value
 */
async function updateInPostgres(email, column, value) {
  if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL to your Neon connection string')
  const driver = 'pg' // installed by `npm run setup` when you pick Neon
  const { default: pg } = await import(driver)
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL })
  await client.connect()
  try {
    const result = await client.query(
      `update "user" set "${column}" = $1 where lower(email) = $2`,
      [value, email],
    )
    return result.rowCount > 0
  } finally {
    await client.end()
  }
}
