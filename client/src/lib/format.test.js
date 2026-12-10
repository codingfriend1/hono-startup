import { describe, expect, it } from 'vitest'
import { dayKey, dayLabel, deviceName, startOfDay, timeAgo, today } from './format.js'

describe('deviceName', () => {
  it('reads common browsers', () => {
    const safari =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15'
    const edge =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0'
    expect(deviceName(safari)).toBe('Safari on macOS')
    expect(deviceName(edge)).toBe('Edge on Windows')
    expect(deviceName('curl/8.5.0')).toBe('Script')
    expect(deviceName(null)).toBe('Unknown device')
  })
})

describe('dates', () => {
  it('labels today and yesterday', () => {
    expect(dayLabel(today())).toBe('Today')
    expect(dayLabel(Temporal.PlainDate.from(today()).subtract({ days: 1 }).toString())).toBe(
      'Yesterday',
    )
  })

  it('groups an instant by its local day', () => {
    expect(dayKey(Temporal.Now.instant().toString())).toBe(today())
  })

  it('turns a local day into an instant a day apart', () => {
    const start = Temporal.Instant.from(startOfDay('2026-03-01'))
    const end = Temporal.Instant.from(startOfDay('2026-03-01', { days: 1 }))
    expect(end.since(start).total('hours')).toBeGreaterThanOrEqual(23)
  })

  it('says how long ago', () => {
    const now = Temporal.Instant.from('2026-12-10T12:00:00Z')
    expect(timeAgo('2026-12-10T11:55:00Z', now)).toMatch(/5 min/)
    expect(timeAgo(null, now)).toBe('Never')
  })
})
