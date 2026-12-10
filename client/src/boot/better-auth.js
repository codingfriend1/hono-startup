import { defineBetterAuth } from 'quasar-app-extension-better-auth-quasar'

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
    noAccess: '/no-access',
  },
  // The server writes its error details for people, so show them.
  errorMessages: 'server',
  messages: {
    'signIn.title': 'Sign in to Admin',
    ADMIN_PASSKEY_REQUIRED: 'Admin access needs a passkey. Sign in with yours to continue.',
    SESSION_NOT_FRESH: 'Confirm with your passkey to make this change.',
  },
})
