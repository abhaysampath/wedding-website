import { describe, it, expect } from 'vitest'
import {
  parseLoginEvents,
  summarizeLoginEvents,
  findUnresolvedFailures,
  criticalFailuresLastDays,
  LOGIN_EVENT_COLUMNS,
} from './_login-events.js'

function makeRow({
  ts = '2026-01-01T11:00:00.000Z',
  guestId = 'g001',
  name = 'Test Guest',
  method = 'phone',
  status = 'failure',
  attemptId = 'a1',
  durationMs = '',
  detail = 'invalid code',
  alerted = '',
} = {}) {
  return [ts, guestId, name, method, status, attemptId, durationMs, detail, alerted]
}

function sheet(rows) {
  return [LOGIN_EVENT_COLUMNS, ...rows]
}

const NOW = Date.parse('2026-01-01T12:00:00.000Z')

describe('parseLoginEvents', () => {
  it('parses rows with header and 1-based rowIndex', () => {
    const events = parseLoginEvents(sheet([makeRow({ status: 'attempt' })]))
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      status: 'attempt',
      method: 'phone',
      guestId: 'g001',
      attemptId: 'a1',
      rowIndex: 2,
    })
  })

  it('tolerates empty input', () => {
    expect(parseLoginEvents(null)).toEqual([])
    expect(parseLoginEvents([LOGIN_EVENT_COLUMNS])).toEqual([])
  })
})

describe('summarizeLoginEvents', () => {
  it('computes running totals, per-method counts and average time-to-success', () => {
    const events = parseLoginEvents(
      sheet([
        makeRow({ status: 'attempt', method: 'phone' }),
        makeRow({ status: 'failure', method: 'phone' }),
        makeRow({ status: 'attempt', method: 'email_code', attemptId: 'a2' }),
        makeRow({
          status: 'success',
          method: 'email_code',
          attemptId: 'a2',
          durationMs: '90000',
        }),
        makeRow({ status: 'success', method: 'google', attemptId: 'a3', durationMs: '30000' }),
      ]),
    )
    const s = summarizeLoginEvents(events)
    expect(s.attempts).toBe(2)
    expect(s.successes).toBe(2)
    expect(s.failures).toBe(1)
    expect(s.avgDurationMs).toBe(60000) // (90000 + 30000) / 2
    expect(s.byMethod.phone).toEqual({ attempts: 1, successes: 0, failures: 1 })
    expect(s.byMethod.email_code).toEqual({ attempts: 1, successes: 1, failures: 0 })
    expect(s.byMethod.google.successes).toBe(1)
  })

  it('returns null average when no durations were recorded', () => {
    const events = parseLoginEvents(sheet([makeRow({ status: 'attempt' })]))
    expect(summarizeLoginEvents(events).avgDurationMs).toBeNull()
  })
})

describe('findUnresolvedFailures', () => {
  it('flags a failure with no success once 15 minutes have passed', () => {
    const events = parseLoginEvents(sheet([makeRow({ status: 'failure', ts: '2026-01-01T11:00:00Z' })]))
    const out = findUnresolvedFailures(events, { now: NOW })
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ guestId: 'g001', alerted: false })
    expect(out[0].methods).toEqual(['phone'])
    expect(out[0].failureRowIndexes).toEqual([2])
  })

  it('does not flag a group that eventually succeeded', () => {
    const events = parseLoginEvents(
      sheet([
        makeRow({ status: 'failure', ts: '2026-01-01T11:00:00Z' }),
        makeRow({ status: 'success', method: 'email_code', ts: '2026-01-01T11:05:00Z' }),
      ]),
    )
    expect(findUnresolvedFailures(events, { now: NOW })).toEqual([])
  })

  it('does not flag a failure newer than the threshold', () => {
    const events = parseLoginEvents(sheet([makeRow({ status: 'failure', ts: '2026-01-01T11:55:00Z' })]))
    expect(findUnresolvedFailures(events, { now: NOW })).toEqual([])
  })

  it('reports already-alerted groups', () => {
    const events = parseLoginEvents(
      sheet([makeRow({ status: 'failure', ts: '2026-01-01T10:00:00Z', alerted: 'yes' })]),
    )
    expect(findUnresolvedFailures(events, { now: NOW })[0].alerted).toBe(true)
  })

  it('groups multiple methods in one attempt', () => {
    const events = parseLoginEvents(
      sheet([
        makeRow({ status: 'attempt', method: 'phone', ts: '2026-01-01T11:00:00Z' }),
        makeRow({ status: 'failure', method: 'phone', ts: '2026-01-01T11:01:00Z' }),
        makeRow({ status: 'attempt', method: 'email_code', ts: '2026-01-01T11:02:00Z' }),
        makeRow({ status: 'failure', method: 'email_code', ts: '2026-01-01T11:03:00Z' }),
      ]),
    )
    const out = findUnresolvedFailures(events, { now: NOW })
    expect(out).toHaveLength(1)
    expect(out[0].methods.sort()).toEqual(['email_code', 'phone'])
    expect(out[0].failureCount).toBe(2)
  })
})

describe('criticalFailuresLastDays', () => {
  it('only includes failures whose last event is within the window', () => {
    const events = parseLoginEvents(
      sheet([
        makeRow({ status: 'failure', attemptId: 'old', ts: '2025-12-01T00:00:00Z' }),
        makeRow({ status: 'failure', attemptId: 'recent', ts: '2026-01-01T10:00:00Z' }),
      ]),
    )
    const out = criticalFailuresLastDays(events, { days: 7, now: NOW })
    expect(out.map(u => u.attemptId)).toEqual(['recent'])
  })
})
