import { z } from 'zod'

const list = z.string().transform((value) =>
  value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean),
)
const flag = z.enum(['true', 'false']).transform((value) => value === 'true')

const ConfigSchema = z
  .object({
    APP_NAME: z.string().min(1),
    APP_URL: z.url(),
    ALLOWED_ORIGINS: list,
    EMAIL_FROM: z.email(),
    ENVIRONMENT: z.enum(['development', 'test', 'production']).default('production'),
    LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error', 'silent']).default('info'),
    DOCS_ENABLED: flag.default(true),
    BETTER_AUTH_SECRET: z.string().min(32, 'Use at least 32 random characters'),
    TURNSTILE_SECRET_KEY: z.string().optional(),
  })
  .refine((config) => config.ENVIRONMENT !== 'production' || config.TURNSTILE_SECRET_KEY, {
    path: ['TURNSTILE_SECRET_KEY'],
    message: 'Required in production to protect the sign-in form',
  })

/** @typedef {z.infer<typeof ConfigSchema>} Config */

/** @type {WeakMap<object, Config>} */
const cache = new WeakMap()

/**
 * Reads and validates settings from the Worker env. Parsed once per env object.
 * Throws a readable error listing every missing or invalid setting.
 *
 * @param {object} env
 * @returns {Config}
 */
export function getConfig(env) {
  let config = cache.get(env)
  if (!config) {
    const result = ConfigSchema.safeParse(env)
    if (!result.success) {
      throw new Error(`Invalid configuration:\n${z.prettifyError(result.error)}`)
    }
    config = result.data
    cache.set(env, config)
  }
  return config
}
