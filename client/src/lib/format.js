/**
 * Dates and numbers for people, in their own time zone and language. Uses Temporal
 * (loaded by src/boot/temporal.js where the browser lacks it) and Intl.
 */

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto', style: 'short' })
const exact = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const longExact = new Intl.DateTimeFormat(undefined, { dateStyle: 'full', timeStyle: 'long' })
const timeOnly = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' })
const dayFormat = new Intl.DateTimeFormat(undefined, {
  weekday: 'long',
  month: 'long',
  day: 'numeric',
})
const numbers = new Intl.NumberFormat()

/** @type {[Intl.RelativeTimeFormatUnit, number][]} Each unit, in seconds. */
const UNITS = [
  ['year', 31_536_000],
  ['month', 2_592_000],
  ['week', 604_800],
  ['day', 86_400],
  ['hour', 3_600],
  ['minute', 60],
]

/** @param {string} iso */
const instant = (iso) => Temporal.Instant.from(iso)

/** @param {string} iso */
const zoned = (iso) => instant(iso).toZonedDateTimeISO(Temporal.Now.timeZoneId())

/**
 * "5 min. ago", "yesterday", "in 3 days".
 *
 * @param {string | null | undefined} iso
 * @param {Temporal.Instant} [now]
 */
export function timeAgo(iso, now = Temporal.Now.instant()) {
  if (!iso) return 'Never'
  const seconds = instant(iso).since(now).total('seconds')
  for (const [unit, size] of UNITS) {
    if (Math.abs(seconds) >= size) return relative.format(Math.round(seconds / size), unit)
  }
  return 'just now'
}

/** "Dec 10, 2026, 2:36 PM", in the viewer's time zone. @param {string | null | undefined} iso */
export const dateTime = (iso) => (iso ? exact.format(instant(iso).epochMilliseconds) : '')

/** With the weekday, seconds, and time zone, for tooltips. @param {string | null | undefined} iso */
export const fullDateTime = (iso) => (iso ? longExact.format(instant(iso).epochMilliseconds) : '')

/** "2:36 PM". @param {string} iso */
export const time = (iso) => timeOnly.format(instant(iso).epochMilliseconds)

/** The local calendar day, such as "2026-12-10", for grouping. @param {string} iso */
export const dayKey = (iso) => zoned(iso).toPlainDate().toString()

/** "Today", "Yesterday", or "Monday, December 8". @param {string} key From `dayKey`. */
export function dayLabel(key) {
  const day = Temporal.PlainDate.from(key)
  const today = Temporal.Now.plainDateISO()
  if (day.equals(today)) return 'Today'
  if (day.equals(today.subtract({ days: 1 }))) return 'Yesterday'
  return dayFormat.format(new Date(day.year, day.month - 1, day.day))
}

/** @param {number} n */
export const number = (n) => numbers.format(n)

/**
 * The start of a local day as an ISO instant, for date filters.
 *
 * @param {string} date Such as "2026-12-10".
 * @param {{ days?: number }} [offset] Days to add, such as 1 for the end of the day.
 */
export const startOfDay = (date, { days = 0 } = {}) =>
  Temporal.PlainDate.from(date)
    .add({ days })
    .toZonedDateTime(Temporal.Now.timeZoneId())
    .toInstant()
    .toString()

/** Today's local date, such as "2026-12-10". */
export const today = () => Temporal.Now.plainDateISO().toString()

/**
 * A short, readable browser name from a user agent, such as "Chrome on macOS".
 *
 * @param {string | null | undefined} userAgent
 */
export function deviceName(userAgent) {
  if (!userAgent) return 'Unknown device'
  const browser = /Edg\//.test(userAgent)
    ? 'Edge'
    : /Firefox\//.test(userAgent)
      ? 'Firefox'
      : /Chrome\//.test(userAgent)
        ? 'Chrome'
        : /Safari\//.test(userAgent)
          ? 'Safari'
          : /curl|node|undici/i.test(userAgent)
            ? 'Script'
            : 'Browser'
  const os = /iPhone|iPad/.test(userAgent)
    ? 'iOS'
    : /Android/.test(userAgent)
      ? 'Android'
      : /Mac OS X/.test(userAgent)
        ? 'macOS'
        : /Windows/.test(userAgent)
          ? 'Windows'
          : /Linux/.test(userAgent)
            ? 'Linux'
            : ''
  return os ? `${browser} on ${os}` : browser
}
