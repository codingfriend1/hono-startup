/**
 * For an admin who lost their passkey and has no other admin to reset it in the panel.
 * Removes the user's passkeys, signs them out everywhere, and turns email sign-in on, so
 * they can sign in with an email code and add a new passkey. Other admins should use
 * "Reset passkeys" in the panel instead, which emails the person and alerts SECURITY_EMAIL.
 *
 *   npm run reset-passkeys -- you@example.com             local D1 database
 *   npm run reset-passkeys -- you@example.com --remote    production D1 database
 *   npm run reset-passkeys:private -- you@example.com            same, with wrangler.private.jsonc
 *   DATABASE_URL="postgres://..." npm run reset-passkeys -- you@example.com    Neon
 *
 * Like make-admin, this goes straight to the database, so it skips the audit log.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'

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
    'Usage: npm run reset-passkeys -- you@example.com [--remote] [--config wrangler.private.jsonc]',
  )
  process.exit(1)
}

// The email is checked above to contain no quotes.
const who = `(select id from "user" where lower(email) = '${email}')`
// Email sign-in goes on first, so a failure partway never leaves the account with no way in.
const statements = [
  `update "user" set email_sign_in_enabled = 1 where lower(email) = '${email}' returning id`,
  `delete from session where user_id = ${who}`,
  `delete from passkey where user_id = ${who}`,
]

const usesD1 = readFileSync(values.config ?? 'wrangler.jsonc', 'utf8').includes('"d1_databases"')
const found = usesD1 ? inD1() : await inPostgres()
if (!found) {
  console.error(`No user with the email ${email}.`)
  process.exit(1)
}
console.log(
  `Removed ${email}'s passkeys and signed them out. They can sign in with an email code and add a new passkey.`,
)

function inD1() {
  const output = execFileSync(
    'npx',
    [
      'wrangler',
      'd1',
      'execute',
      'DB',
      '--config',
      values.config ?? 'wrangler.jsonc',
      ...(values.remote ? ['--remote', '--env', 'production'] : ['--local']),
      '--json',
      '--command',
      statements.join('; '),
    ],
    { encoding: 'utf8' },
  )
  const results = JSON.parse(output)
  return results[0].results.length > 0
}

async function inPostgres() {
  if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL to your Neon connection string')
  const driver = 'pg' // installed by `npm run setup` when you pick Neon
  const { default: pg } = await import(driver)
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL })
  await client.connect()
  try {
    await client.query('begin')
    const result = await client.query(statements[0].replace('= 1', '= true'))
    await client.query(statements[1])
    await client.query(statements[2])
    await client.query('commit')
    return result.rowCount > 0
  } finally {
    await client.end()
  }
}
