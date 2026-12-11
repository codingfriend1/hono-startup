import { describe, expect, it } from 'vitest'
import { unstable_readConfig } from 'wrangler'
import { baseConfig } from '@codingfriend1/hono-kit'
import { settings } from './settings.js'

const fields = { ...baseConfig, ...settings }
/** @param {string | undefined} env */
const read = (env) => unstable_readConfig({ config: 'wrangler.jsonc', env }, { hideWarnings: true })

// Secrets are listed under env.production; locally they come from .dev.vars.
const secrets = read('production').secrets?.required ?? []

describe('settings', () => {
  for (const env of [undefined, 'production']) {
    const name = env ?? 'local'
    const config = read(env)

    it(`${name}: every var and secret in wrangler.jsonc is a known setting`, () => {
      for (const key of [...Object.keys(config.vars), ...secrets]) {
        expect(fields, `${key} is not in src/settings.js`).toHaveProperty(key)
      }
    })

    it(`${name}: every setting without a default is a var or a secret`, () => {
      for (const [key, field] of Object.entries(fields)) {
        if (field.safeParse(undefined).success) continue // optional, or has a default
        expect([...Object.keys(config.vars), ...secrets], `${key} is missing`).toContain(key)
      }
    })

    it(`${name}: no secret is in vars, where it would be committed`, () => {
      for (const key of secrets) expect(config.vars).not.toHaveProperty(key)
    })
  }

  it('production requires Turnstile', () => {
    expect(read('production').secrets?.required).toContain('TURNSTILE_SECRET_KEY')
  })
})
