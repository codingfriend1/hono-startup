/**
 * Changes one user by email, straight in the database. Asks which database (local, or a
 * deployed environment from wrangler.jsonc or wrangler.private.jsonc) unless --env and
 * --config say, and asks you to type the Worker's name before changing a deployed one.
 *
 *   npm run user -- make-admin you@example.com
 *   npm run user -- enable-email-sign-in you@example.com
 *   npm run user -- reset-passkeys you@example.com
 *   npm run user -- make-admin you@example.com --env production --config private --yes
 *   DATABASE_URL="postgres://..." npm run user -- make-admin you@example.com    Neon
 *
 * These skip the audit log and security alerts, since they don't go through the app. Use
 * them only for the first admin, or when the last admin is locked out; otherwise use the
 * admin panel.
 */
import { parseArgs } from 'node:util'
import { chooseTarget, confirmTarget, targetArgs, wrangler } from '@codingfriend1/hono-kit/cli'

/**
 * Each change, as SQL statements run in order. `email` is checked to contain no quotes.
 * The first statement must return the user's id, so a missing user is noticed.
 *
 * @type {Record<string, { about: string, done: string, sql: (email: string) => string[] }>}
 */
const changes = {
  'make-admin': {
    about: 'Give an existing user the admin role. New users: add them to ADMIN_EMAILS instead.',
    done: '{email} is now an admin. They may need to sign in again.',
    sql: (email) => [
      `update "user" set role = 'admin' where lower(email) = '${email}' returning id`,
    ],
  },
  'enable-email-sign-in': {
    about:
      'Turn email codes and magic links back on, after confirming an account recovery request.',
    done: 'Email sign-in is on for {email}. They can ask for a sign-in code now.',
    sql: (email) => [
      `update "user" set email_sign_in_enabled = 1 where lower(email) = '${email}' returning id`,
    ],
  },
  'reset-passkeys': {
    about:
      'Remove a locked-out admin’s passkeys and sessions, and turn email sign-in on. Other admins: use Reset passkeys in the panel.',
    done: 'Removed {email}’s passkeys and signed them out. They can sign in with an email code and add a new passkey.',
    // Email sign-in goes on first, so a failure partway never leaves the account with no way in.
    sql: (email) => {
      const who = `(select id from "user" where lower(email) = '${email}')`
      return [
        `update "user" set email_sign_in_enabled = 1 where lower(email) = '${email}' returning id`,
        `delete from session where user_id = ${who}`,
        `delete from passkey where user_id = ${who}`,
      ]
    },
  },
}

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    env: { type: 'string' },
    config: { type: 'string' },
    yes: { type: 'boolean', default: false },
  },
})
const [name, rawEmail] = positionals
const change = changes[name ?? '']
const email = rawEmail?.trim().toLowerCase()
if (!change || !email || !/^[^\s@'"]+@[^\s@'"]+$/.test(email)) {
  console.error(
    `Usage: npm run user -- <${Object.keys(changes).join('|')}> you@example.com [--env local|production] [--config private] [--yes]`,
  )
  process.exit(1)
}

const statements = change.sql(email)
const found = await (process.env.DATABASE_URL ? inPostgres(statements) : inD1(statements)).catch(
  (/** @type {Error} */ error) => {
    console.error(error.message)
    process.exit(1)
  },
)
if (!found) {
  console.error(`No user with the email ${email}. Have them sign in once, then run this again.`)
  process.exit(1)
}
console.log(change.done.replace('{email}', email))

/** @param {string[]} sql */
async function inD1(sql) {
  const target = await chooseTarget({ env: values.env, config: values.config })
  await confirmTarget(target, { action: `${name} ${email}: ${change.about}`, yes: values.yes })
  const output = wrangler([
    'd1',
    'execute',
    'DB',
    ...targetArgs(target),
    target.remote ? '--remote' : '--local',
    '--json',
    '--command',
    sql.join('; '),
  ])
  return JSON.parse(output)[0].results.length > 0
}

/** @param {string[]} sql */
async function inPostgres(sql) {
  const driver = 'pg' // installed by `npm run setup` when you pick Neon
  const { default: pg } = await import(driver)
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL })
  await client.connect()
  try {
    await client.query('begin')
    const [first, ...rest] = sql.map((statement) => statement.replaceAll('= 1', '= true'))
    const result = await client.query(first)
    for (const statement of rest) await client.query(statement)
    await client.query('commit')
    return result.rowCount > 0
  } finally {
    await client.end()
  }
}
