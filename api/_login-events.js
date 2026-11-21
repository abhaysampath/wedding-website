/**
 * Login-event model + aggregation (pure helpers, unit-tested).
 *
 * Events are appended to the `LOGIN_EVENTS` tab by /api/login-event. One row per
 * event:
 *   Timestamp | GuestId | Name | Method | Status | AttemptId | DurationMs | Detail | Alerted
 *
 * Status: "attempt" | "success" | "failure".
 * AttemptId groups every attempt in a flow (across methods) so we can measure
 * "first attempt -> eventual success" and detect unresolved failures.
 */

export const LOGIN_EVENTS_TAB = 'LOGIN_EVENTS'
export const LOGIN_EVENT_COLUMNS = [
  'Timestamp',
  'GuestId',
  'Name',
  'Method',
  'Status',
  'AttemptId',
  'DurationMs',
  'Detail',
  'Alerted',
]

export const LOGIN_METHODS = ['google', 'phone', 'email_code', 'email_link', 'invite', 'unknown']
export const LOGIN_STATUSES = ['attempt', 'success', 'failure']

function cell(row, idx) {
  return idx === undefined ? '' : String(row[idx] ?? '').trim()
}

export function parseLoginEvents(values) {
  if (!Array.isArray(values) || values.length < 2) return []
  const [header, ...rows] = values
  const idx = {}
  for (const name of LOGIN_EVENT_COLUMNS) {
    idx[name] = header.findIndex(h => String(h).trim().toLowerCase() === name.toLowerCase())
  }
  const out = []
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i] || []
    const timestamp = cell(row, idx.Timestamp)
    const status = cell(row, idx.Status).toLowerCase()
    if (!timestamp && !status) continue
    const durationRaw = cell(row, idx.DurationMs)
    out.push({
      rowIndex: i + 2, // +1 for header, +1 for 1-based
      timestamp,
      guestId: cell(row, idx.GuestId),
      name: cell(row, idx.Name),
      method: (cell(row, idx.Method) || 'unknown').toLowerCase(),
      status,
      attemptId: cell(row, idx.AttemptId),
      durationMs: durationRaw === '' ? null : Number(durationRaw),
      detail: cell(row, idx.Detail),
      alerted: cell(row, idx.Alerted),
    })
  }
  return out
}

/** All-time running totals + per-method breakdown + average time-to-success. */
export function summarizeLoginEvents(events) {
  const byMethod = {}
  let attempts = 0
  let successes = 0
  let failures = 0
  let durationSum = 0
  let durationCount = 0

  for (const e of events) {
    const m = e.method || 'unknown'
    if (!byMethod[m]) byMethod[m] = { attempts: 0, successes: 0, failures: 0 }
    if (e.status === 'attempt') {
      attempts++
      byMethod[m].attempts++
    } else if (e.status === 'success') {
      successes++
      byMethod[m].successes++
      if (Number.isFinite(e.durationMs) && e.durationMs > 0) {
        durationSum += e.durationMs
        durationCount++
      }
    } else if (e.status === 'failure') {
      failures++
      byMethod[m].failures++
    }
  }

  return {
    attempts,
    successes,
    failures,
    byMethod,
    avgDurationMs: durationCount > 0 ? Math.round(durationSum / durationCount) : null,
    successDurationSample: durationCount,
  }
}

/**
 * Attempt groups that failed and never succeeded, where the last event is at
 * least `thresholdMs` old. These are the "did not resolve within 15 minutes"
 * cases we alert on. Groups already marked Alerted are flagged.
 */
export function findUnresolvedFailures(events, { thresholdMs = 15 * 60 * 1000, now } = {}) {
  const nowMs = typeof now === 'number' ? now : Date.parse(now || '') || Date.now()
  const groups = new Map()

  for (const e of events) {
    const key = e.attemptId || `${e.guestId || '?'}:${e.method || '?'}:${e.timestamp}`
    if (!groups.has(key)) {
      groups.set(key, {
        key,
        events: [],
        hasSuccess: false,
        methods: new Set(),
        guestId: '',
        name: '',
        alerted: false,
      })
    }
    const g = groups.get(key)
    g.events.push(e)
    if (e.status === 'success') g.hasSuccess = true
    if (e.method) g.methods.add(e.method)
    if (e.guestId) g.guestId = e.guestId
    if (e.name) g.name = e.name
    if (String(e.alerted || '').trim() !== '') g.alerted = true
  }

  const unresolved = []
  for (const g of groups.values()) {
    if (g.hasSuccess) continue
    const failures = g.events.filter(e => e.status === 'failure')
    if (failures.length === 0) continue
    const times = g.events.map(e => Date.parse(e.timestamp)).filter(Number.isFinite)
    if (times.length === 0) continue
    const last = Math.max(...times)
    if (nowMs - last < thresholdMs) continue
    unresolved.push({
      attemptId: g.key,
      guestId: g.guestId,
      name: g.name,
      methods: [...g.methods],
      failureCount: failures.length,
      attemptCount: g.events.filter(e => e.status === 'attempt').length,
      firstAttempt: new Date(Math.min(...times)).toISOString(),
      lastEvent: new Date(last).toISOString(),
      detail: failures[failures.length - 1].detail,
      alerted: g.alerted,
      failureRowIndexes: failures.map(e => e.rowIndex).filter(Boolean),
    })
  }

  return unresolved.sort((a, b) => a.lastEvent.localeCompare(b.lastEvent))
}

/** Unresolved failures whose last event is within the last N days. */
export function criticalFailuresLastDays(events, { days = 7, now } = {}) {
  const nowMs = typeof now === 'number' ? now : Date.parse(now || '') || Date.now()
  const cutoff = nowMs - days * 24 * 60 * 60 * 1000
  return findUnresolvedFailures(events, { now: nowMs }).filter(u => {
    const t = Date.parse(u.lastEvent)
    return Number.isFinite(t) && t >= cutoff
  })
}
