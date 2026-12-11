/** Lengths of time in milliseconds, for date math such as `ago(30 * DAY)`. */
export const MINUTE = 60_000
export const HOUR = 60 * MINUTE
export const DAY = 24 * HOUR

/**
 * The moment this long before `now`.
 *
 * @param {number} ms
 * @param {Date | number} [now]
 */
export const ago = (ms, now = Date.now()) => new Date(new Date(now).getTime() - ms)
