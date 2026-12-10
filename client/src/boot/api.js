import { Dialog } from 'quasar'
import { connectApi } from '../lib/api.js'
import SudoDialog from '../components/SudoDialog.vue'

/**
 * Connects API errors to the screens that fix them: a passkey sign-in when admin access
 * needs one, and a quick passkey check (sudo mode) before a change.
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
    confirm: () =>
      new Promise((resolve) => {
        Dialog.create({ component: SudoDialog })
          .onOk(() => resolve(true))
          .onCancel(() => resolve(false))
      }),
  })
}
