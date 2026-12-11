/**
 * Turns email sign-in (codes and magic links) back on for an existing user, such as after
 * confirming an account recovery request. Admins can also do this through
 * POST /api/auth/admin/update-user.
 *
 *   npm run enable-email-sign-in -- you@example.com             local D1 database
 *   npm run enable-email-sign-in -- you@example.com --remote    production D1 database
 *   npm run enable-email-sign-in:private -- you@example.com            same, with wrangler.private.jsonc
 *   DATABASE_URL="postgres://..." npm run enable-email-sign-in -- you@example.com    Neon
 */
import { updateUserFromArgs } from './update-user.js'

await updateUserFromArgs({
  script: 'enable-email-sign-in',
  column: 'email_sign_in_enabled',
  value: true,
  done: 'Email sign-in is on for {email}. They can ask for a sign-in code now.',
})
