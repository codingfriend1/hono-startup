import { Dialog } from 'quasar'
import { defineBetterAuth } from 'quasar-app-extension-better-auth-quasar'
import SudoDialog from '../components/SudoDialog.vue'
import { api, request } from '../lib/api.js'
import { downloadJson } from '../lib/sudo.js'

/**
 * Sign-in for the panel, from better-auth-quasar. The panel is on the same origin as the
 * API, so `baseURL` stays unset. Admins sign in with a passkey; an email code is only for
 * the first sign-in, before they have one.
 */
export default defineBetterAuth({
  signInMethods: { passkey: true, magicLink: false },
  routes: {
    signIn: '/sign-in',
    account: '/account',
    afterSignIn: '/',
    afterSignOut: '/sign-in',
    noAccess: '/me', // people without a staff role manage their own account there
  },
  // In production the server requires Turnstile on email codes (see `captcha` in
  // src/auth.js). Build with ADMIN_TURNSTILE_SITE_KEY set; without it the check is off.
  captcha: {
    provider: 'cloudflare-turnstile',
    siteKey: import.meta.env.ADMIN_TURNSTILE_SITE_KEY,
  },
  // Changes need a passkey sign-in from the last few minutes (sudo mode). When the server
  // says the sign-in is too old, ask for the passkey, then the change goes ahead.
  reauthenticate: () =>
    new Promise((resolve) => {
      Dialog.create({ component: SudoDialog })
        .onOk(() => resolve(true))
        .onCancel(() => resolve(false))
    }),
  // "Download your data" on the account page: everything the app stores about you.
  onDataExportRequest: async () =>
    downloadJson(await request(() => api.api.account.export.$get()), 'my-data.json'),
  // The server writes its error details for people, so show them.
  errorMessages: 'server',
  messages: {
    'signIn.title': 'Sign in to Admin',
    ADMIN_PASSKEY_REQUIRED: 'Admin access needs a passkey. Sign in with yours to continue.',
    SESSION_NOT_FRESH: 'Confirm with your passkey to make this change.',
    // The download starts right away (onDataExportRequest above); nothing is emailed.
    'dataExport.body':
      'Download a copy of everything this app stores about you: your account, passkeys, sessions, and activity.',
    'dataExport.submit': 'Download',
    'dataExport.done': 'Your download has started.',
    // Deleting is confirmed by email (see user.deleteUser in src/auth.js).
    'deleteAccount.body':
      "We'll email you a link to confirm. Opening it, on this device, permanently deletes your account. The audit log keeps its record.",
  },
})
