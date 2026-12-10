// Type checks the panel, .vue files included, with vue-tsc. The server uses TypeScript 7,
// which vue-tsc can't run on yet, so this points vue-tsc at the panel's own TypeScript 6.
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
process.argv.push('-p', 'jsconfig.json', '--noEmit')
require('vue-tsc').run(require.resolve('typescript/lib/tsc'))
