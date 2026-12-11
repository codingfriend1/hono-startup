import { describe, expect, it } from 'vitest'
import { roleLabel, staffRole } from './roles.js'

describe('staffRole', () => {
  it('finds the highest staff role', () => {
    expect(staffRole('user,support')).toBe('support')
    expect(staffRole('viewer, admin')).toBe('admin')
    expect(staffRole('user')).toBeNull()
    expect(staffRole(null)).toBeNull()
  })

  it('labels roles', () => {
    expect(roleLabel('support')).toBe('Support')
    expect(roleLabel('user')).toBe('User')
  })
})
