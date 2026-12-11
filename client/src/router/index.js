import { createRouter, createWebHistory } from 'vue-router'
import { useBetterAuthStore } from 'quasar-app-extension-better-auth-quasar'
import routes from './routes.js'
import { STAFF_ROLES } from '../lib/roles.js'

/**
 * The router. better-auth-quasar's guards handle sign-in and roles (route meta). This adds
 * the panel's own rule: staff pages need a session that signed in with a passkey, the same
 * rule the server enforces.
 */
export default function () {
  const router = createRouter({
    scrollBehavior: (_to, _from, saved) => saved ?? { left: 0, top: 0 },
    routes,
    history: createWebHistory(import.meta.env.QUASAR_VUE_ROUTER_BASE),
  })

  router.beforeEach(async (to) => {
    if (!to.meta.roles?.length) return true
    const auth = useBetterAuthStore()
    await auth.ready()
    // Signed out or not staff: the extension's guard sends them on.
    if (!auth.isAuthenticated || !auth.hasRole([...STAFF_ROLES])) return true
    if (auth.session?.signInMethod !== 'passkey') {
      // Making a first passkey upgrades the session on the server, so check before asking.
      await auth.refresh()
      if (auth.session?.signInMethod === 'passkey') return true
      return { name: 'verify', query: { redirect: to.fullPath } }
    }
    return true
  })

  router.afterEach((to) => {
    const title = to.matched.findLast((record) => record.meta.title)?.meta.title
    document.title = title ? `${title} · Admin` : 'Admin'
  })

  return router
}
