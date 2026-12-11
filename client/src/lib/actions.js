/**
 * Plain-language names for audit log actions. The server records the endpoint, such as
 * `auth /admin/ban-user`; this turns it into "Banned a user".
 */

/** @type {Record<string, { done: string, failed?: string }>} */
const NAMES = {
  'auth /sign-in/email-otp': {
    done: 'Signed in with an email code',
    failed: 'Email code sign-in failed',
  },
  'auth /passkey/verify-authentication': {
    done: 'Signed in with a passkey',
    failed: 'Passkey sign-in failed',
  },
  'auth /magic-link/verify': { done: 'Signed in with a link', failed: 'Sign-in link failed' },
  'auth /email-otp/send-verification-otp': {
    done: 'Asked for an email code',
    failed: 'Email code request failed',
  },
  'auth /sign-in/magic-link': { done: 'Asked for a sign-in link' },
  'auth /sign-out': { done: 'Signed out' },
  'auth /passkey/verify-registration': {
    done: 'Added a passkey',
    failed: 'Adding a passkey failed',
  },
  'auth /passkey/generate-register-options': {
    done: 'Started adding a passkey',
    failed: 'Adding a passkey was blocked',
  },
  'auth /passkey/delete-passkey': {
    done: 'Removed a passkey',
    failed: 'Removing a passkey failed',
  },
  'auth /passkey/update-passkey': { done: 'Renamed a passkey' },
  'auth /passkey/list-user-passkeys': { done: 'Viewed their passkeys' },
  'auth /update-user': { done: 'Changed their account', failed: 'Account change failed' },
  'auth /email-otp/request-email-change': { done: 'Asked to change their email' },
  'auth /email-otp/change-email': { done: 'Changed their email', failed: 'Email change failed' },
  'auth /delete-user': { done: 'Asked to delete their account' },
  'auth /delete-user/callback': { done: 'Deleted their account' },
  'auth /revoke-session': { done: 'Signed out a device' },
  'auth /revoke-sessions': { done: 'Signed out everywhere' },
  'auth /revoke-other-sessions': { done: 'Signed out other devices' },
  'auth /admin/ban-user': { done: 'Banned a user', failed: 'Ban failed' },
  'auth /admin/unban-user': { done: 'Unbanned a user', failed: 'Unban failed' },
  'auth /admin/set-role': { done: 'Changed a role', failed: 'Role change failed' },
  'auth /admin/update-user': { done: 'Changed a user', failed: 'User change failed' },
  'auth /admin/remove-user': { done: 'Deleted a user', failed: 'Delete failed' },
  'auth /admin/revoke-user-sessions': { done: 'Signed a user out everywhere' },
  'auth /admin/revoke-user-session': { done: "Signed out one of a user's devices" },
  'auth /admin/list-users': { done: 'Listed users' },
  'auth /admin/get-user': { done: 'Viewed a user' },
  'auth /admin/list-user-sessions': { done: "Viewed a user's sessions" },
  'auth /admin/impersonate-user': { done: 'Impersonated a user', failed: 'Impersonation blocked' },
  'GET /api/admin/users': { done: 'Viewed the user list' },
  'GET /api/admin/stats': { done: 'Viewed the overview' },
  'GET /api/admin/audit-log': { done: 'Viewed the audit log' },
  'GET /api/admin/info': { done: 'Opened the admin panel' },
  'GET /api/admin/health': { done: 'Viewed the health page' },
  'GET /api/admin/access-review': { done: 'Viewed the access review' },
  'POST /api/admin/access-review': {
    done: 'Recorded an access review',
    failed: 'Access review failed',
  },
  'access review': { done: 'Completed an access review' },
  'GET /api/account/export': { done: 'Downloaded their data' },
  'cron daily': { done: 'Daily job ran', failed: 'Daily job failed' },
  'alert failed-sign-ins': { done: 'Alert: many failed sign-ins' },
  'alert new-staff': { done: 'Alert: new staff member' },
  'alert bulk-delete': { done: 'Alert: many accounts deleted' },
  'alert recovery-request': { done: 'Alert: account recovery email sent' },
  'alert recovery-granted': { done: 'Alert: email sign-in turned back on' },
  'alert access-review': { done: 'Alert: access review due' },
}

/** Quick filters for the audit log: what each one matches, by action prefix. */
export const ACTION_GROUPS = [
  { label: 'Sign-ins', value: 'auth /sign-in' },
  { label: 'Passkeys', value: 'auth /passkey' },
  { label: 'Admin changes', value: 'auth /admin' },
  { label: 'Account changes', value: 'auth /update-user' },
  { label: 'Admin views', value: 'GET /api/admin' },
  { label: 'Security alerts', value: 'alert ' },
  { label: 'Daily job', value: 'cron ' },
]

/**
 * What happened, in words.
 *
 * @param {{ action: string, outcome: string, details?: Record<string, unknown> | null }} entry
 */
export function describe(entry) {
  const name = NAMES[entry.action] ?? NAMES[entry.action.replace(/\/[0-9a-f-]{20,}$/i, '/{id}')]
  if (/^GET \/api\/admin\/users\/.+\/export$/.test(entry.action)) {
    return entry.outcome === 'success' ? "Downloaded a user's data" : 'Data download was blocked'
  }
  if (
    entry.action === 'GET /api/admin/users/{id}' ||
    /^GET \/api\/admin\/users\/./.test(entry.action)
  ) {
    return entry.outcome === 'success' ? 'Viewed a user' : 'Viewing a user was blocked'
  }
  if (name) {
    if (entry.outcome === 'success') return detailed(name.done, entry)
    return name.failed ?? `${name.done} (${entry.outcome === 'denied' ? 'denied' : 'failed'})`
  }
  // Something without a name yet: show the request itself.
  const [method, path] = entry.action.split(' ')
  const verb =
    {
      GET: 'Viewed',
      POST: 'Created',
      PUT: 'Replaced',
      PATCH: 'Changed',
      DELETE: 'Deleted',
      auth: 'Auth',
    }[method] ?? method
  return `${verb} ${path}`
}

/**
 * Adds what changed, when the entry says.
 *
 * @param {string} text
 * @param {{ details?: Record<string, unknown> | null }} entry
 */
function detailed(text, { details }) {
  if (!details) return text
  if (typeof details.role === 'string') return `${text} to ${details.role}`
  if (typeof details.emailSignInEnabled === 'boolean') {
    return `Turned email sign-in ${details.emailSignInEnabled ? 'on' : 'off'}`
  }
  return text
}

/** How the outcome looks: a color and a short word. */
export const OUTCOMES = {
  success: { color: 'positive', label: 'Success' },
  failure: { color: 'warning', label: 'Failed' },
  denied: { color: 'negative', label: 'Denied' },
}
