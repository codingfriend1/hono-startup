import { describe as group, expect, it } from 'vitest'
import { describe } from './actions.js'

group('describe', () => {
  it('names known actions by outcome', () => {
    expect(describe({ action: 'auth /admin/ban-user', outcome: 'success' })).toBe('Banned a user')
    expect(describe({ action: 'auth /sign-in/email-otp', outcome: 'failure' })).toBe(
      'Email code sign-in failed',
    )
  })

  it('says what changed', () => {
    expect(
      describe({ action: 'auth /admin/set-role', outcome: 'success', details: { role: 'admin' } }),
    ).toBe('Changed a role to admin')
    expect(
      describe({
        action: 'auth /admin/update-user',
        outcome: 'success',
        details: { emailSignInEnabled: false },
      }),
    ).toBe('Turned email sign-in off')
  })

  it('marks denied actions that have no failure name', () => {
    expect(describe({ action: 'auth /revoke-session', outcome: 'denied' })).toBe(
      'Signed out a device (denied)',
    )
  })

  it('names user pages whatever the id', () => {
    expect(describe({ action: 'GET /api/admin/users/abc123', outcome: 'success' })).toBe(
      'Viewed a user',
    )
  })

  it('falls back to the request itself', () => {
    expect(describe({ action: 'DELETE /api/notes/7', outcome: 'success' })).toBe(
      'Deleted /api/notes/7',
    )
  })

  it('names exports, alerts, and the daily job', () => {
    expect(describe({ action: 'GET /api/admin/users/abc123/export', outcome: 'success' })).toBe(
      "Downloaded a user's data",
    )
    expect(describe({ action: 'alert new-staff', outcome: 'success' })).toBe(
      'Alert: new staff member',
    )
    expect(describe({ action: 'cron daily', outcome: 'failure' })).toBe('Daily job failed')
  })
})
