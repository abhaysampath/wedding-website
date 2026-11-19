/**
 * Random guest audit — READ-ONLY.
 *
 * Picks a random sample of real guests from the sheet and verifies the access
 * they *should* get (which weddings they're invited to), plus invite-PIN
 * eligibility/coverage. It NEVER signs in, NEVER calls Firebase, and therefore
 * NEVER sends SMS or email. There is deliberately no "sign in" option.
 *
 * Usage:
 *   node --env-file=.env scripts/audit-random-users.mjs [--limit=25] [--seed=123]
 */

import { google } from 'googleapis'
import SHEET_CONFIG from '../api/_sheets-config.js'
import { isPinEligible, sanitizeInviteCode } from '../api/_invite.js'

const args = process.argv.slice(2)
if (args.some(a => /--(signin|sms|login)/i.test(a))) {
  console.error(
    'Refusing: this audit is READ-ONLY. Automated sign-in could send real SMS/email to guests.',
  )
  process.exit(1)
}

function getArg(name, fallback) {
  const hit = args.find(a => a.startsWith(`--${name}=`))
  return hit ? hit.split('=')[1] : fallback
}
const LIMIT = Math.max(1, parseInt(getArg('limit', '25'), 10) || 25)
const SEED = parseInt(getArg('seed', ''), 10)

// Deterministic PRNG when a seed is provided, so runs are reproducible.
let seedState = Number.isFinite(SEED) ? SEED : Date.now()
function rand() {
  seedState = (seedState * 1103515245 + 12345) & 0x7fffffff
  return seedState / 0x7fffffff
}

// Mirrors api/content.js parseWeddings.
export function parseWeddings(val) {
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

async function main() {
  const sheetId = process.env.GOOGLE_SHEET_ID
  const serviceEmail = process.env.GOOGLE_SERVICE_EMAIL
  const rawKey = process.env.GOOGLE_PRIVATE_KEY
  if (!sheetId || !serviceEmail || !rawKey) {
    console.error('Missing GOOGLE_SHEET_ID / GOOGLE_SERVICE_EMAIL / GOOGLE_PRIVATE_KEY')
    process.exit(1)
  }
  const privateKey = rawKey.replace(/^["']|["']$/g, '').replace(/\\n/g, '\n')
  const auth = new google.auth.JWT({
    email: serviceEmail,
    key: privateKey,
    scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly'],
  })
  const sheets = google.sheets({ version: 'v4', auth })
  const tab = process.env.GOOGLE_SHEET_TAB || SHEET_CONFIG.guests.tab
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: sheetId,
    range: `${tab}!A:S`,
  })
  const rows = res.data.values || []
  const header = rows[0] || []
  const col = label =>
    header.findIndex(h => String(h).trim().toLowerCase() === String(label).toLowerCase())
  const C = SHEET_CONFIG.guests.columns
  const idx = {
    title: col(C.title),
    firstName: col(C.firstName),
    lastName: col(C.lastName),
    plusOne: col(C.plusOne),
    invitedTo: col(C.invitedTo),
    invitePin: col(C.invitePin),
  }

  // Real (non-TEST) guests only.
  const guests = []
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r]
    if (String(cell(row, idx.title)).trim().toUpperCase() === 'TEST') continue
    const firstName = cell(row, idx.firstName).trim()
    const lastName = cell(row, idx.lastName).trim()
    if (!firstName && !lastName) continue
    guests.push({
      sheetRow: r + 1,
      firstName,
      lastName,
      plusOne: cell(row, idx.plusOne).trim(),
      invitedTo: cell(row, idx.invitedTo).trim(),
      pin: cell(row, idx.invitePin).trim(),
      title: cell(row, idx.title).trim(),
    })
  }

  if (guests.length === 0) {
    console.log('No real guests found.')
    return
  }

  // Random sample without replacement.
  const pool = [...guests]
  const sample = []
  for (let i = 0; i < Math.min(LIMIT, pool.length); i++) {
    const j = Math.floor(rand() * pool.length)
    sample.push(pool.splice(j, 1)[0])
  }

  console.log(`\n🔎 Random guest audit — ${sample.length} of ${guests.length} real guests`)
  console.log(`(READ-ONLY — no sign-in, no SMS/email)\n`)

  let failures = 0
  console.log('Row  Guest                 Invited To      -> weddings          PIN')
  for (const g of sample) {
    const weddings = parseWeddings(g.invitedTo)
    const eligible = isPinEligible({ title: g.title, plusOne: g.plusOne })
    const pinOk = !eligible || Boolean(sanitizeInviteCode(g.pin))
    const weddingsOk =
      weddings.length >= 1 && weddings.every(w => w === 'us' || w === 'india')
    const ok = weddingsOk && pinOk
    if (!ok) failures++
    console.log(
      `${String(g.sheetRow).padEnd(5)}${`${g.firstName} ${g.lastName}`.slice(0, 21).padEnd(22)}${(g.invitedTo || '(blank)').slice(0, 15).padEnd(16)} -> ${weddings.join('+').padEnd(17)} ${eligible ? (pinOk ? 'present' : 'MISSING') : 'n/a'} ${ok ? '' : '❌'}`,
    )
  }

  if (failures > 0) {
    console.error(
      `\n❌ ${failures} guest(s) failed the access/PIN checks. Missing PINs are normally generated on the next content load; if they persist, verify the hidden "InvitePin" column exists.`,
    )
    process.exit(1)
  }
  console.log(`\n✅ All ${sample.length} sampled guests map to the expected access and PIN coverage.`)
}

main().catch(err => {
  console.error('Audit failed:', err?.response?.data?.error?.message || err.message)
  process.exit(1)
})
