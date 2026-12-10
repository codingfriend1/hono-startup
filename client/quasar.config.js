// The admin panel. https://quasar.dev/quasar-cli-vite/quasar-config-file
import { defineConfig } from '@quasar/app-vite'

export default defineConfig(() => ({
  boot: ['temporal', 'api'],
  css: ['app.scss'],
  // Icons are imported one by one as SVG (see src/lib/icons.js), so no icon font loads.
  extras: [],

  build: {
    target: { browser: ['es2022', 'firefox115', 'chrome115', 'safari16'] },
    vueRouterMode: 'history',
    // The Worker serves the panel at /admin; the files go where its static assets expect them.
    publicPath: '/admin/',
    vueRouterBase: '/admin/',
    distDir: 'dist/public/admin',
    // Settings starting with ADMIN_ reach the panel's code as import.meta.env.ADMIN_*, such as
    // ADMIN_TURNSTILE_SITE_KEY, the Cloudflare Turnstile site key for email codes in production.
    env: { clientPrefix: 'ADMIN_' },
  },

  devServer: {
    port: 9000,
    open: false,
    // Same origin in development too: API calls go through the dev server to `npm run dev`.
    proxy: {
      '/api': { target: 'http://localhost:8787', changeOrigin: false },
      '/health': { target: 'http://localhost:8787' },
    },
  },

  framework: {
    config: { dark: 'auto' },
    iconSet: 'svg-material-symbols-outlined',
    plugins: ['Notify', 'Dialog', 'Dark', 'LocalStorage'],
  },
}))
