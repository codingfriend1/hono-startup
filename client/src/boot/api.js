import { connectApi } from '../lib/api.js'

/**
 * Connects API errors to the screen that fixes them: a passkey sign-in when admin access
 * needs one. The quick passkey check before a change (sudo mode) is in boot/better-auth.js.
 *
 * @param {{ router: import('vue-router').Router }} params
 */
export default ({ router }) => {
  connectApi({
    passkeyRequired: () => {
      const current = router.currentRoute.value
      if (current.name !== 'verify') {
        void router.replace({ name: 'verify', query: { redirect: current.fullPath } })
      }
    },
  })
}
