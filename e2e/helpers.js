import { readFileSync, readdirSync } from 'node:fs'

const LOG = new URL('./.state/server.log', import.meta.url)
const log = () => readFileSync(LOG, 'utf8')

/**
 * Does something that emails a sign-in code, then returns that code. Locally, Wrangler
 * saves each email's text to a file and logs where; this waits for the next one sent to
 * the address.
 *
 * @param {string} email
 * @param {() => Promise<unknown>} send
 */
export async function codeFrom(email, send) {
  const start = log().length
  await send()
  for (let attempt = 0; attempt < 40; attempt++) {
    const sent = [
      ...log()
        .slice(start)
        .matchAll(/^To: (\S+)[\s\S]*?^Text: (\S+)$/gm),
    ]
    const file = sent.find(([, to]) => to === email)?.[2]
    const code = file && readFileSync(file, 'utf8').match(/\b(\d{6})\b/)?.[1]
    if (code) return code
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  throw new Error(`No sign-in code was emailed to ${email}`)
}

/**
 * Does something that emails a link, then returns the first link in that email.
 *
 * @param {string} email
 * @param {() => Promise<unknown>} send
 */
export async function linkFrom(email, send) {
  const start = log().length
  await send()
  for (let attempt = 0; attempt < 40; attempt++) {
    const sent = [
      ...log()
        .slice(start)
        .matchAll(/^To: (\S+)[\s\S]*?^Text: (\S+)$/gm),
    ]
    const file = sent.find(([, to]) => to === email)?.[2]
    const link = file && readFileSync(file, 'utf8').match(/https?:\/\/\S+/)?.[0]
    if (link) return link
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  throw new Error(`No link was emailed to ${email}`)
}

/**
 * Signs someone in through the API, as their own app would, so the panel has people to
 * manage. A wrong code first, when asked, so there's a failed attempt on record.
 *
 * @param {import('@playwright/test').APIRequestContext} api
 * @param {string} email
 * @param {{ failFirst?: boolean }} [options]
 */
export async function signUp(api, email, { failFirst = false } = {}) {
  // Like a browser on the app's own origin, which Better Auth checks once cookies are set.
  const headers = { origin: 'http://localhost:8799' }
  const otp = await codeFrom(email, () =>
    api.post('/api/auth/email-otp/send-verification-otp', {
      headers,
      data: { email, type: 'sign-in' },
    }),
  )
  if (failFirst)
    await api.post('/api/auth/sign-in/email-otp', { headers, data: { email, otp: '000000' } })
  const response = await api.post('/api/auth/sign-in/email-otp', { headers, data: { email, otp } })
  if (!response.ok()) throw new Error(`Sign-in failed for ${email}: ${await response.text()}`)
}

/**
 * Makes every session look older than it is, so the next admin change needs the passkey
 * again (sudo mode). Writes to the local database that `wrangler dev` uses.
 *
 * @param {number} minutes
 */
export async function ageSessions(minutes) {
  const { DatabaseSync } = await import('node:sqlite')
  const folder = new URL('./.state/v3/d1/miniflare-D1DatabaseObject/', import.meta.url)
  const file = readdirSync(folder).find(
    (name) => name.endsWith('.sqlite') && name !== 'metadata.sqlite',
  )
  if (!file) throw new Error('No local database found')
  const db = new DatabaseSync(new URL(file, folder).pathname)
  // The server has the database open too: wait for it rather than fail
  db.exec('PRAGMA busy_timeout = 10000')
  db.prepare('UPDATE session SET created_at = created_at - ?').run(minutes * 60_000)
  db.close()
}
