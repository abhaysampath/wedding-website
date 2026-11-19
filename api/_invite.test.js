import { describe, it, expect } from 'vitest'
import {
  sanitizeInviteCode,
  initialsFor,
  generateInvitePin,
  isPinEligible,
  looksLikeCompleteCode,
  MIN_INVITE_CODE_LENGTH,
} from './_invite.js'

describe('sanitizeInviteCode', () => {
  it('lowercases and strips whitespace/newlines/punctuation', () => {
    expect(sanitizeInviteCode('  PD7K2M \n')).toBe('pd7k2m')
    expect(sanitizeInviteCode('pd-7k.2m!')).toBe('pd7k2m')
    expect(sanitizeInviteCode('\tpd 7k__2m\r\n')).toBe('pd7k2m')
    expect(sanitizeInviteCode('pd7k2m/#gallery')).toBe('pd7k2mgallery')
  })

  it('handles accented and emoji characters', () => {
    expect(sanitizeInviteCode('Pé7🎉K2M')).toBe('pe7k2m')
  })

  it('returns empty string for nullish input', () => {
    expect(sanitizeInviteCode(null)).toBe('')
    expect(sanitizeInviteCode(undefined)).toBe('')
  })
})

describe('initialsFor', () => {
  it('uses first letter of first and last name, lowercased', () => {
    expect(initialsFor('Phil', 'Disanto')).toBe('pd')
    expect(initialsFor('Rebecca', 'Erde')).toBe('re')
    expect(initialsFor('Élodie', 'Ñuñez')).toBe('en')
  })

  it('is empty when a name is missing', () => {
    expect(initialsFor('', 'Only')).toBe('o')
    expect(initialsFor('', '')).toBe('')
  })
})

describe('generateInvitePin', () => {
  it('creates initials + 4 unambiguous alphanumerics', () => {
    const pin = generateInvitePin('Phil', 'Disanto')
    expect(pin).toMatch(/^pd[a-hj-km-np-z2-9]{4}$/)
    expect(pin).toHaveLength(MIN_INVITE_CODE_LENGTH)
  })

  it('avoids ambiguous characters (i, l, o, 0, 1)', () => {
    for (let i = 0; i < 200; i++) {
      const pin = generateInvitePin('Test', 'User')
      expect(pin.slice(2)).not.toMatch(/[ilo01]/)
    }
  })

  it('returns empty when names are unusable', () => {
    expect(generateInvitePin('', '')).toBe('')
  })
})

describe('isPinEligible', () => {
  it('skips TEST, KIDS and +1 dependent rows', () => {
    expect(isPinEligible({ title: 'TEST', plusOne: 'N/A' })).toBe(false)
    expect(isPinEligible({ title: 'KIDS', plusOne: 'N/A' })).toBe(false)
    expect(isPinEligible({ title: '', plusOne: 'Is+1' })).toBe(false)
  })

  it('allows normal guests and +1 heads', () => {
    expect(isPinEligible({ title: '', plusOne: 'N/A' })).toBe(true)
    expect(isPinEligible({ title: 'Mr.', plusOne: 'Allowed+1' })).toBe(true)
  })
})

describe('looksLikeCompleteCode', () => {
  it('requires the full initials + 4 characters', () => {
    expect(looksLikeCompleteCode('pd7k2m')).toBe(true)
    expect(looksLikeCompleteCode(' PD7K2M ')).toBe(true)
    expect(looksLikeCompleteCode('pd7k')).toBe(false)
    expect(looksLikeCompleteCode('')).toBe(false)
  })
})
