// Puts _headers at the root of the Worker's static assets (client/dist/public), where
// Cloudflare reads it. Quasar builds the panel one folder down, in /admin.
import { copyFileSync } from 'node:fs'

copyFileSync(
  new URL('../_headers', import.meta.url),
  new URL('../dist/public/_headers', import.meta.url),
)
