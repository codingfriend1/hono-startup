import { Dialog } from 'quasar'
import SudoDialog from '../components/SudoDialog.vue'
import { ApiError } from './api.js'

/**
 * Runs a request to this app's own routes that needs a recent passkey sign-in (sudo mode).
 * When the server says the sign-in is too old, asks for the passkey, then tries once more.
 * Better Auth's admin actions do this through better-auth-quasar instead.
 *
 * @template T
 * @param {() => Promise<T>} run
 * @returns {Promise<T>}
 */
export async function withSudo(run) {
  try {
    return await run()
  } catch (problem) {
    if (!(problem instanceof ApiError) || problem.code !== 'SESSION_NOT_FRESH') throw problem
    const confirmed = await new Promise((resolve) => {
      Dialog.create({ component: SudoDialog })
        .onOk(() => resolve(true))
        .onCancel(() => resolve(false))
    })
    if (!confirmed) {
      throw new ApiError({ status: 0, code: 'CANCELLED', message: 'Nothing was changed.' })
    }
    return run()
  }
}

/**
 * Saves JSON as a file download.
 *
 * @param {unknown} data
 * @param {string} filename
 */
export function downloadJson(data, filename) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
  )
  const link = Object.assign(document.createElement('a'), { href: url, download: filename })
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
