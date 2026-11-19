import SHEET_CONFIG from '../_sheets-config.js'
import { isAllowedOrigin } from '../_origin.js'
import { applyLimit } from '../_rate-limit.js'
import { getSessionCookieHeader, mintSessionToken } from '../_session.js'
import { sanitizeInviteCode, initialsFor, looksLikeCompleteCode } from '../_invite.js'

const ROLE_MAP = {
  bride: 'bride',
  groom: 'groom',
  closefamily: 'close_family',
  'br-family': 'invited_guest',
  'br-friends': 'invited_guest',
  'gr-friends': 'invited_guest',
  'gr-family': 'invited_guest',
  vendor: 'vendor',
  'n/a': 'invited_guest',
}

const PLUSONE_VALUES = ['+1NOTALLOWED', 'N/A', 'Allowed+1', 'Is+1']

function normalizePlusOne(raw) {
  const v = String(raw || '').trim()
  return PLUSONE_VALUES.includes(v) ? v : 'N/A'
}

function normalizeRole(raw) {
  return ROLE_MAP[String(raw || '').trim().toLowerCase()] || 'invited_guest'
}

function inferSide(firstName, lastName, relationship, roleRaw) {
  const full = `${firstName} ${lastName}`.toLowerCase()
  if (full === 'abhay sampath' || full.startsWith('abhay')) return 'groom'
  if (full === 'rebecca erde' || full.startsWith('rebecca')) return 'bride'
  const rel = (relationship || '').toLowerCase()
  if (rel.includes('abhay')) return 'groom'
  if (rel.includes('rebecca')) return 'bride'
  if (roleRaw === 'Br-Family') return 'bride'
  return 'bride'
}

function parseWeddings(val) {
  const v = String(val || '').toLowerCase()
  const hasUs = v.includes('us')
  const hasIndia = v.includes('india')
  if (v.includes('both') || (hasUs && hasIndia)) return ['us', 'india']
  if (hasIndia) return ['india']
  if (hasUs) return ['us']
  return ['us']
}

function cell(row, idx) {
  return idx === undefined ? '' : String(row[idx] || '')
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' })
  }
  if (!isAllowedOrigin(req)) {
    return res.status(403).json({ error: 'Forbidden' })
  }

  const limited = applyLimit(req, res, 'content')
  if (limited) return limited

  const sheetId = process.env.GOOGLE_SHEET_ID
  const serviceEmail = process.env.GOOGLE_SERVICE_EMAIL
  const privateKey = process.env.GOOGLE_PRIVATE_KEY
  if (!sheetId || !serviceEmail || !privateKey || privateKey.length < 200) {
    return res.status(503).json({ error: 'Sheet not configured' })
  }

  const code = sanitizeInviteCode(req.query?.code || req.url.split('/').pop())
  if (!code) {
    return res.status(400).json({ found: false, reason: 'empty' })
  }
  if (!looksLikeCompleteCode(code)) {
    return res.status(200).json({ found: false, reason: 'too_short' })
  }

  try {
    const { google } = await import('googleapis')
    const auth = new google.auth.JWT({
      email: serviceEmail,
      key: privateKey.replace(/\\n/g, '\n'),
      scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly'],
    })
    const sheets = google.sheets({ version: 'v4', auth })
    const tabName = process.env.GOOGLE_SHEET_TAB || SHEET_CONFIG.guests.tab
    const cols = SHEET_CONFIG.guests.columns

    const res2 = await sheets.spreadsheets.values.get({
      spreadsheetId: sheetId,
      range: `${tabName}!A:S`,
    })
    const rows = res2.data.values || []
    const header = rows[0] || []
    const colMap = {}
    for (const [field, label] of Object.entries(cols)) {
      const idx = header.findIndex(h => String(h).trim().toLowerCase() === label.toLowerCase())
      if (idx !== -1) colMap[field] = idx
    }

    // Find the guest whose InvitePin matches (case-insensitive after sanitize).
    let matchIdx = -1
    const initials = code.slice(0, 2)
    const initialMatches = []
    for (let r = 1; r < rows.length; r++) {
      const row = rows[r]
      const pin = sanitizeInviteCode(cell(row, colMap.invitePin))
      const first = cell(row, colMap.firstName).trim()
      const last = cell(row, colMap.lastName).trim()
      if (pin && pin === code) {
        matchIdx = r
        break
      }
      if (initialsFor(first, last) === initials) {
        initialMatches.push({ r, first, last })
      }
    }

    if (matchIdx < 0) {
      // If the initials prefix matches exactly one guest, suggest them so the
      // client can skip the name-search step.
      const suggestion =
        initialMatches.length === 1
          ? {
              guestId: `g${String(initialMatches[0].r).padStart(3, '0')}`,
              firstName: initialMatches[0].first,
              lastName: initialMatches[0].last,
            }
          : null
      return res.status(200).json({ found: false, reason: 'no_match', suggestion })
    }

    const row = rows[matchIdx]
    const firstName = cell(row, colMap.firstName).trim()
    const lastName = cell(row, colMap.lastName).trim()
    const roleRaw = cell(row, colMap.role).trim()
    const guestId = `g${String(matchIdx).padStart(3, '0')}`
    const guest = {
      id: guestId,
      title: cell(row, colMap.title).trim(),
      firstName,
      lastName,
      side: inferSide(firstName, lastName, cell(row, colMap.relationship), roleRaw),
      relationship: cell(row, colMap.relationship).trim(),
      role: normalizeRole(roleRaw),
      weddings: parseWeddings(cell(row, colMap.invitedTo)),
      plusOne: normalizePlusOne(cell(row, colMap.plusOne)),
      email: cell(row, colMap.email).trim(),
      phone: cell(row, colMap.phone).trim(),
      address: cell(row, colMap.address).trim(),
      dietaryPreferences: cell(row, colMap.dietaryPreferences).trim(),
      rsvpUs: cell(row, colMap.rsvpUs).trim(),
      rsvpIndia: cell(row, colMap.rsvpIndia).trim(),
    }

    // Mint the HttpOnly session cookie so subsequent API calls are authorized.
    const token = mintSessionToken({ guestId, role: guest.role })
    res.setHeader('Set-Cookie', getSessionCookieHeader(token))
    return res.status(200).json({ found: true, guest })
  } catch (err) {
    console.error('Invite resolve failed:', err)
    return res.status(502).json({ error: err?.response?.data?.error?.message || err.message })
  }
}
