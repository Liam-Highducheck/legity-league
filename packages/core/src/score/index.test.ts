import { describe, expect, it } from 'vitest'
import { scoreNights } from './index.ts'
import { appleScore, interruptionPoints } from './apple.ts'

const base = { sleep_end: null, deep_min: 60, rem_min: 80, awake_min: 5, wake_count: 1, timezone: 'Australia/Sydney' }

function night(user: string, date: string, startIso: string, duration: number, extra: object = {}) {
  return { user_id: user, night_date: date, sleep_start: startIso, duration_min: duration, ...base, ...extra }
}

const FIXTURE = [
  night('u1', '2026-10-01', '2026-09-30T22:45:00+10:00', 470),
  night('u1', '2026-10-02', '2026-10-01T23:05:00+10:00', 430),
  night('u1', '2026-10-03', '2026-10-02T23:40:00+10:00', 390, { awake_min: 25, wake_count: 4 }),
  night('u1', '2026-10-04', '2026-10-03T22:30:00+10:00', 500),
  night('u1', '2026-10-05', '2026-10-04T23:50:00+11:00', 455),
  night('u1', '2026-10-06', '2026-10-05T22:55:00+11:00', 480, { sleep_start: null }),
  night('u2', '2026-10-05', '2026-10-04T21:30:00+11:00', 520, { awake_min: null, wake_count: null }),
  night('u2', '2026-10-06', '2026-10-05T21:35:00+11:00', 515),
]

describe('scoreNights', () => {
  it('scores each user from their own history', () => {
    expect(scoreNights(FIXTURE).map((n) => [n.user_id, n.night_date, n.sleep_score])).toMatchInlineSnapshot(`
      [
        [
          "u1",
          "2026-10-01",
          99,
        ],
        [
          "u1",
          "2026-10-02",
          95,
        ],
        [
          "u1",
          "2026-10-03",
          82,
        ],
        [
          "u1",
          "2026-10-04",
          100,
        ],
        [
          "u1",
          "2026-10-05",
          90,
        ],
        [
          "u1",
          "2026-10-06",
          null,
        ],
        [
          "u2",
          "2026-10-05",
          null,
        ],
        [
          "u2",
          "2026-10-06",
          100,
        ],
      ]
    `)
  })

  it('returns null when the inputs are missing', () => {
    const scored = scoreNights(FIXTURE)
    expect(scored.find((n) => n.user_id === 'u1' && n.night_date === '2026-10-06')!.sleep_score).toBeNull()
    expect(scored.find((n) => n.user_id === 'u2' && n.night_date === '2026-10-05')!.sleep_score).toBeNull()
  })
})

// Points Apple itself showed for these inputs (Health app, 2026-11/12).
describe('matches Apple', () => {
  const ctx = { timezone: 'UTC', goalMin: 480 }
  const at = (date: string, minAfterMidnight: number, duration = 480) => ({
    night_date: date, sleep_start: new Date(Date.parse(`${date}T00:00:00Z`) + minAfterMidnight * 60_000).toISOString(),
    sleep_end: null, duration_min: duration, timezone: 'UTC', awake_min: 0, wake_count: 0, deep_min: null, rem_min: null,
  })
  const part = (key: string, offset: number, duration = 480) =>
    appleScore.compute(at('2026-12-02', offset, duration), [at('2026-12-01', 0)], ctx)!.parts.find((p) => p.key === key)!.points

  it.each([[471, 49], [451, 48], [446, 47], [429, 46], [413, 44], [408, 43], [382, 39], [358, 36], [338, 33], [320, 30], [302, 28], [247, 22], [120, 2]])(
    'duration %i min = %i', (min, pts) => expect(part('duration', 0, min)).toBe(pts))
  it.each([[15, 30], [26, 28], [32, 27], [44, 24], [51, 22], [91, 13], [112, 9], [164, 0], [-65, 30], [-71, 29], [-92, 27], [-110, 25], [-161, 24]])(
    'bedtime %i min off = %i', (off, pts) => expect(part('bedtime', off)).toBe(pts))
  it.each([[0, 0, 20], [2, 3, 20], [3, 14, 19], [3, 19, 18], [4, 45, 12], [6, 22, 16], [9, 18, 11], [9, 60, 8]])(
    '%i wake-ups, %i min = %i', (w, m, pts) => expect(interruptionPoints(w, m).points).toBe(pts))
  it('total is the sum of whole parts', () => {
    const r = appleScore.compute({ ...at('2026-12-02', 44, 302), wake_count: 6, awake_min: 22 }, [at('2026-12-01', 0)], ctx)!
    expect(r.score).toBe(68)
  })
})
