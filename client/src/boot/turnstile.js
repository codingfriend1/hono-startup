/**
 * Cloudflare Turnstile for email code requests. In production the server requires a
 * Turnstile token on the endpoints that send email (see `captcha` in src/auth.js), and
 * better-auth-quasar doesn't send one yet. Until it does, this adds the token to those
 * requests. It's off unless ADMIN_TURNSTILE_SITE_KEY is set at build time.
 */

const SITE_KEY = process.env.ADMIN_TURNSTILE_SITE_KEY
const PROTECTED = ['/api/auth/email-otp/send-verification-otp', '/api/auth/sign-in/magic-link']

/** @typedef {{ render(el: HTMLElement, options: Record<string, unknown>): string, execute(id: string): void, reset(id: string): void }} Turnstile */

/** @returns {Promise<Turnstile>} */
function loadTurnstile() {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
    script.async = true
    script.onload = () => resolve(/** @type {any} */ (window).turnstile)
    script.onerror = () => reject(new Error("Couldn't load the bot check"))
    document.head.appendChild(script)
  })
}

export default () => {
  if (!SITE_KEY) return
  /** @type {Promise<Turnstile> | undefined} */
  let ready
  const container = document.createElement('div')
  container.style.cssText = 'position:fixed;bottom:16px;right:16px;z-index:9999'
  document.body.appendChild(container)

  /** A fresh token. Turnstile shows a check only when it needs the person to click. */
  async function token() {
    const turnstile = await (ready ??= loadTurnstile())
    return new Promise((resolve, reject) => {
      container.replaceChildren()
      const id = turnstile.render(container, {
        sitekey: SITE_KEY,
        appearance: 'interaction-only',
        execution: 'execute',
        callback: (/** @type {string} */ value) => {
          resolve(value)
          setTimeout(() => container.replaceChildren(), 0)
        },
        'error-callback': () => reject(new Error('The bot check failed. Try again.')),
      })
      turnstile.execute(id)
    })
  }

  const send = window.fetch.bind(window)
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), location.href)
    if (url.origin !== location.origin || !PROTECTED.includes(url.pathname))
      return send(input, init)
    const headers = new Headers(
      init?.headers ?? (input instanceof Request ? input.headers : undefined),
    )
    headers.set('x-captcha-response', await token())
    return send(input, { ...init, headers })
  }
}
