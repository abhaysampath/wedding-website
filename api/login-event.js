import { isAllowedOrigin } from './_origin.js'
import { applyLimit } from './_rate-limit.js'
import {
  LOGIN_EVENTS_TAB,
  LOGIN_EVENT_COLUMNS,
  LOGIN_METHODS,
  LOGIN_STATUSES,
} from './_login-events.js'

let _tabReady = false

async function ensureTab(sheets, sheetId) {
  if (_tabReady) return
  try {
    const meta = await sheets.spreadsheets.get({ spreadsheetId: sheetId })
    const exists = (meta.data.sheets || []).some(s => s.properties?.title === LOGIN_EVENTS_TAB)
    if (!exists) {
      await sheets.spreadsheets.batchUpdate({
        spreadsheetId: sheetId,
        requestBody: {
          requests: [{ addSheet: { properties: { title: LOGIN_EVENTS_TAB } } }],
        },
      })
    }
    const head = await sheets.spreadsheets.values.get({
      spreadsheetId: sheetId,
      range: `${LOGIN_EVENTS_TAB}!A1:I1`,
    })
    if (!head.data.values || head.data.values.length === 0) {
      await sheets.spreadsheets.values.update({
        spreadsheetId: sheetId,
        range: `${LOGIN_EVENTS_TAB}!A1`,
        valueInputOption: 'RAW',
        requestBody: { values: [LOGIN_EVENT_COLUMNS] },
      })
    }
    _tabReady = true
  } catch (err) {
    // Non-fatal: fall through and try to append anyway.
    console.warn('LOGIN_EVENTS tab setup skipped:', err?.message || err)
  }
}

function clean(val, max = 200) {
  return String(val ?? '')
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .slice(0, max)
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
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

  let body = {}
  try {
    body = typeof req.body === 'object' ? req.body : JSON.parse(req.body || '{}')
  } catch {
    body = {}
  }

  const status = clean(body.status, 20).toLowerCase()
  if (!LOGIN_STATUSES.includes(status)) {
    return res.status(400).json({ error: 'Invalid status' })
  }
  const methodRaw = clean(body.method, 20).toLowerCase()
  const method = LOGIN_METHODS.includes(methodRaw) ? methodRaw : 'unknown'
  const duration =
    body.durationMs === undefined || body.durationMs === null || body.durationMs === ''
      ? ''
      : Number.isFinite(Number(body.durationMs))
        ? Math.max(0, Math.round(Number(body.durationMs)))
        : ''

  const row = [
    new Date().toISOString(),
    clean(body.guestId, 20),
    clean(body.name, 120),
    method,
    status,
    clean(body.attemptId, 64),
    duration === '' ? '' : String(duration),
    clean(body.detail, 300),
    '', // Alerted
  ]

  try {
    const { google } = await import('googleapis')
    const auth = new google.auth.JWT({
      email: serviceEmail,
      key: privateKey.replace(/\\n/g, '\n'),
      scopes: ['https://www.googleapis.com/auth/spreadsheets'],
    })
    const sheets = google.sheets({ version: 'v4', auth })
    await ensureTab(sheets, sheetId)
    await sheets.spreadsheets.values.append({
      spreadsheetId: sheetId,
      range: `${LOGIN_EVENTS_TAB}!A1`,
      valueInputOption: 'RAW',
      insertDataOption: 'INSERT_ROWS',
      requestBody: { values: [row] },
    })
    return res.status(200).json({ ok: true })
  } catch (err) {
    console.error('Login event append failed:', err?.message || err)
    return res.status(200).json({ ok: false }) // analytics must never break sign-in
  }
}
