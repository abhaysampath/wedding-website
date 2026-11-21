/**
 * Client-side login analytics. Fire-and-forget: never throws, never blocks.
 * Groups every attempt in a flow under one AttemptId (kept in sessionStorage)
 * so the report can measure time from first attempt to eventual success and
 * detect unresolved failures.
 */

const ATTEMPT_KEY = 'login_attempt_id'
const START_KEY = 'login_attempt_started'

function safeGet(key) {
  try {
    return sessionStorage.getItem(key)
  } catch {
    return null
  }
}
function safeSet(key, val) {
  try {
    sessionStorage.setItem(key, val)
  } catch {
    /* ignore */
  }
}
function safeRemove(key) {
  try {
    sessionStorage.removeItem(key)
  } catch {
    /* ignore */
  }
}

function newId() {
  try {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID()
  } catch {
    /* ignore */
  }
  return `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`
}

function post(payload) {
  try {
    fetch('/api/login-event', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => {})
  } catch {
    /* ignore */
  }
}

export function startLoginAttempt(method, meta = {}) {
  let attemptId = safeGet(ATTEMPT_KEY)
  if (!attemptId) {
    attemptId = newId()
    safeSet(ATTEMPT_KEY, attemptId)
  }
  if (!safeGet(START_KEY)) safeSet(START_KEY, String(Date.now()))
  post({ ...meta, method, status: 'attempt', attemptId })
  return attemptId
}

export function completeLogin(method, meta = {}) {
  const attemptId = safeGet(ATTEMPT_KEY) || ''
  const started = Number(safeGet(START_KEY) || 0)
  const durationMs = started ? Math.max(0, Date.now() - started) : ''
  post({ ...meta, method, status: 'success', attemptId, durationMs })
  safeRemove(ATTEMPT_KEY)
  safeRemove(START_KEY)
}

export function failLogin(method, meta = {}) {
  const attemptId = safeGet(ATTEMPT_KEY) || ''
  const started = Number(safeGet(START_KEY) || 0)
  const durationMs = started ? Math.max(0, Date.now() - started) : ''
  post({ ...meta, method, status: 'failure', attemptId, durationMs })
}
