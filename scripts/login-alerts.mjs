/**
 * Login-failure alert — runs every 15 minutes.
 *
 * Reads the LOGIN_EVENTS tab and emails any attempt group that failed and did
 * NOT resolve (no success) within 15 minutes. Groups already alerted (Alerted
 * column set) are skipped, then marked so we don't spam.
 *
 * Covers ALL sign-in methods (google, phone, email_code, email_link, invite)
 * because they share the same event log.
 *
 * Env: GOOGLE_SHEET_ID, GOOGLE_SERVICE_EMAIL, GOOGLE_PRIVATE_KEY,
 *      SMTP_USER, SMTP_PASS, REPORT_RECIPIENT (or NOTIFICATION_EMAIL).
 */

import { google } from 'googleapis'
import {
  LOGIN_EVENTS_TAB,
  parseLoginEvents,
  findUnresolvedFailures,
} from '../api/_login-events.js'

const RECIPIENT = (process.env.REPORT_RECIPIENT || process.env.NOTIFICATION_EMAIL || '').trim()
const SMTP_USER = process.env.SMTP_USER
const SMTP_PASS = process.env.SMTP_PASS

function fmt(iso) {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString()
}

async function main() {
  const sheetId = process.env.GOOGLE_SHEET_ID
  const serviceEmail = process.env.GOOGLE_SERVICE_EMAIL
  const rawKey = process.env.GOOGLE_PRIVATE_KEY
  if (!sheetId || !serviceEmail || !rawKey) {
    console.error('Missing GOOGLE_* env')
    process.exit(1)
  }
  const privateKey = rawKey.replace(/^["']|["']$/g, '').replace(/\\n/g, '\n')
  const auth = new google.auth.JWT({
    email: serviceEmail,
    key: privateKey,
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  })
  const sheets = google.sheets({ version: 'v4', auth })

  let values = []
  try {
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId: sheetId,
      range: `${LOGIN_EVENTS_TAB}!A:I`,
    })
    values = res.data.values || []
  } catch (err) {
    console.log(`No ${LOGIN_EVENTS_TAB} tab yet (${err?.message || err}) — nothing to check.`)
    return
  }

  const events = parseLoginEvents(values)
  const unresolved = findUnresolvedFailures(events, { thresholdMs: 15 * 60 * 1000 }).filter(
    u => !u.alerted,
  )

  if (unresolved.length === 0) {
    console.log(`No unresolved login failures (${events.length} events).`)
    return
  }

  console.log(`⚠️  ${unresolved.length} unresolved login failure(s):`)
  for (const u of unresolved) {
    console.log(
      `  • ${u.name || u.guestId || '(unknown)'} — methods: ${u.methods.join(', ') || 'unknown'} — first attempt ${fmt(u.firstAttempt)} — ${u.failureCount} failure(s)`,
    )
  }

  if (!RECIPIENT || !SMTP_USER || !SMTP_PASS) {
    console.warn('SMTP/recipient not configured — cannot email alerts (non-fatal).')
    return
  }

  const rows = unresolved
    .map(
      u =>
        `<tr><td>${u.name || u.guestId || '(unknown)'}</td><td>${u.methods.join(', ') || 'unknown'}</td><td>${fmt(u.firstAttempt)}</td><td>${u.attemptCount}</td><td>${u.failureCount}</td><td>${u.detail || ''}</td></tr>`,
    )
    .join('')

  const html = `<html><body style="font-family:sans-serif;color:#333;max-width:800px;margin:0 auto;padding:20px">
    <h2 style="color:#b00020">⚠️ Unresolved login failures (15+ min)</h2>
    <p>These guests attempted to sign in and did not gain access within 15 minutes.</p>
    <table border="1" cellpadding="6" cellspacing="0" style="border-collapse:collapse">
      <tr><th>Guest</th><th>Method(s)</th><th>First attempt</th><th>Attempts</th><th>Failures</th><th>Last error</th></tr>
      ${rows}
    </table>
  </body></html>`
  const text =
    `Unresolved login failures (15+ min)\n\n` +
    unresolved
      .map(
        u =>
          `• ${u.name || u.guestId || '(unknown)'} — ${u.methods.join(', ') || 'unknown'} — first ${fmt(u.firstAttempt)} — ${u.failureCount} failure(s) — ${u.detail || ''}`,
      )
      .join('\n')

  const nodemailer = await import('nodemailer')
  const transporter = nodemailer.default.createTransport({
    host: 'smtp.gmail.com',
    port: 587,
    secure: false,
    auth: { user: SMTP_USER, pass: SMTP_PASS },
  })
  await transporter.sendMail({
    from: SMTP_USER,
    to: RECIPIENT,
    subject: `⚠️ ${unresolved.length} unresolved login failure(s)`,
    text,
    html,
  })
  console.log(`Alert emailed to ${RECIPIENT}`)

  // Mark the failure rows as alerted (column I) so we don't repeat.
  const rowIndexes = [...new Set(unresolved.flatMap(u => u.failureRowIndexes))]
  if (rowIndexes.length > 0) {
    await sheets.spreadsheets.values.batchUpdate({
      spreadsheetId: sheetId,
      requestBody: {
        valueInputOption: 'RAW',
        data: rowIndexes.map(r => ({
          range: `${LOGIN_EVENTS_TAB}!I${r}`,
          values: [['yes']],
        })),
      },
    })
    console.log(`Marked ${rowIndexes.length} failure row(s) as alerted.`)
  }
}

main().catch(err => {
  console.error('Login alert failed:', err?.message || err)
  process.exit(1)
})
