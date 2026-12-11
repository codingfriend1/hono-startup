/**
 * Gives an existing user the admin role. For new users, add them to ADMIN_EMAILS instead.
 *
 *   npm run make-admin -- you@example.com             local D1 database
 *   npm run make-admin -- you@example.com --remote    production D1 database
 *   Add --config wrangler.private.jsonc to use another Wrangler config.
 *   DATABASE_URL="postgres://..." npm run make-admin -- you@example.com    Neon
 */
import { updateUserFromArgs } from './update-user.js'

await updateUserFromArgs({
  script: 'make-admin',
  column: 'role',
  value: 'admin',
  done: '{email} is now an admin. They may need to sign in again.',
})
