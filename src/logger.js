import { structuredLogger } from '@hono/structured-logger'
import { getConfig } from './config.js'

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 }

/** @typedef {keyof typeof LEVELS} LogLevel */
/** @typedef {(message: string, fields?: Record<string, unknown>) => void} LogFn */
/** @typedef {{ debug: LogFn, info: LogFn, warn: LogFn, error: LogFn, child: (fields: Record<string, unknown>) => Logger }} Logger */

/**
 * A tiny JSON logger. Cloudflare Workers Logs indexes every field, so log objects, not strings.
 *
 * @param {LogLevel} [level]
 * @param {Record<string, unknown>} [base] Fields added to every line, such as the request ID.
 * @returns {Logger}
 */
export function createLogger(level = 'info', base = {}) {
  /** @param {Exclude<LogLevel, 'silent'>} name @returns {LogFn} */
  const write = (name) => (message, fields) => {
    if (LEVELS[name] < LEVELS[level]) return
    console[name]({ level: name, message, ...base, ...fields })
  }
  return {
    debug: write('debug'),
    info: write('info'),
    warn: write('warn'),
    error: write('error'),
    child: (fields) => createLogger(level, { ...base, ...fields }),
  }
}

/** @param {unknown} error */
export const serializeError = (error) =>
  error instanceof Error
    ? { name: error.name, message: error.message, stack: error.stack }
    : { error }

/**
 * Request logging: one line per request, tied to its request ID.
 * Use `c.var.logger` in handlers to log with the same ID.
 */
export const requestLogger = () =>
  structuredLogger({
    createLogger: (c) =>
      createLogger(getConfig(/** @type {Env} */ (c.env)).LOG_LEVEL, { requestId: c.var.requestId }),
    onResponse: (logger, c, elapsedMs) => {
      logger.info('request', {
        method: c.req.method,
        path: c.req.path,
        status: c.res.status,
        elapsedMs,
      })
    },
    onError: (logger, error, c, elapsedMs) => {
      const status = /** @type {{ status?: number }} */ (error).status ?? 500
      const fields = { method: c.req.method, path: c.req.path, status, elapsedMs }
      if (status < 500) logger.info('request', fields)
      else logger.error('request failed', { ...fields, ...serializeError(error) })
    },
  })
