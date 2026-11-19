import crypto from 'node:crypto'

/**
 * Invite-PIN helpers.
 *
 * A guest's invite code is: two initials + four random alphanumerics, e.g.
 * "Phil Disanto" -> "pd" + "7k2m" = "pd7k2m". It is stored in the (hidden)
 * `InvitePin` sheet column and is NOT one-time use — it can sign the guest in on
 * any device, any number of times.
 *
 * Codes are matched after sanitizing: lowercased and stripped of every
 * non-alphanumeric character (spaces, punctuation, newlines, emoji, etc.).
 */

// Avoid visually ambiguous characters (i, l, o, 0, 1).
export const PIN_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'
export const PIN_RANDOM_LENGTH = 4

/** Lowercase + strip everything that isn't a-z/0-9. */
export function sanitizeInviteCode(raw) {
  return String(raw ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]/g, '')
}

/** First letter of first + last name, lowercased. e.g. "Phil","Disanto" -> "pd". */
export function initialsFor(firstName, lastName) {
  const a = String(firstName || '')
    .normalize('NFKD')
    .replace(/[^a-zA-Z]/g, '')
  const b = String(lastName || '')
    .normalize('NFKD')
    .replace(/[^a-zA-Z]/g, '')
  return (a.charAt(0) + b.charAt(0)).toLowerCase()
}

function randomChars(n) {
  let out = ''
  for (let i = 0; i < n; i++) {
    out += PIN_ALPHABET[crypto.randomInt(0, PIN_ALPHABET.length)]
  }
  return out
}

/** Generate a fresh invite code for a guest. */
export function generateInvitePin(firstName, lastName) {
  const prefix = initialsFor(firstName, lastName)
  if (prefix.length < 2) return ''
  return prefix + randomChars(PIN_RANDOM_LENGTH)
}

/**
 * TEST users, +1s (their dependent rows) and KIDS never sign in themselves, so
 * they never get a PIN — only the main guest does.
 */
export function isPinEligible({ title, plusOne } = {}) {
  const t = String(title || '').trim().toUpperCase()
  const p = String(plusOne || '').trim()
  if (t === 'TEST' || t === 'KIDS') return false
  if (p === 'Is+1') return false
  return true
}

export const MIN_INVITE_CODE_LENGTH = 2 + PIN_RANDOM_LENGTH

/** True when the (sanitized) code has enough characters to be a candidate. */
export function looksLikeCompleteCode(code) {
  return sanitizeInviteCode(code).length >= MIN_INVITE_CODE_LENGTH
}
