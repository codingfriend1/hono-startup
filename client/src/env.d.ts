import 'vue-router'

declare module 'vue-router' {
  interface RouteMeta {
    /** The page's name, for the browser tab and the mobile header. */
    title?: string
  }
}

declare module '*.svg' {
  const url: string
  export default url
}

declare global {
  interface ImportMetaEnv {
    /** Where the panel lives, such as /admin/. Set by quasar.config.js `build.vueRouterBase`. */
    readonly QUASAR_VUE_ROUTER_BASE: string
    /** Cloudflare Turnstile site key, set when building for production. */
    readonly ADMIN_TURNSTILE_SITE_KEY?: string
  }
}
