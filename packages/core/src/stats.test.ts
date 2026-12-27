import { describe, expect, it } from 'vitest'
import { addDays } from './dates.ts'
import { currentStreaks, extremeWindow, mostBox, stdDev, topTied, type StatsNight } from './stats.ts'
import { formatSpread, joinNames } from './format.ts'

const members = [
  { user_id: 'a', name: 'Alex' },
  { user_id: 'b', name: 'Bo' },
  { user_id: 'c', name: 'Cam' },
]

function n(user: string, date: string, dur: number, score: number | null = null): StatsNight {
  return { user_id: user, night_date: date, duration_min: dur, restorative_min: null, sleep_score: score }
}

describe('stdDev', () => {
  it('is the population standard deviation', () => {
    expect(stdDev([2, 4, 4, 4, 5, 5, 7, 9])).toBe(2)
    expect(stdDev([480, 480, 480])).toBe(0)
    expect(stdDev([480])).toBe(0)
    expect(stdDev([])).toBe(0)
  })
})

describe('mostBox', () => {
  const nights = [
    n('a', '2026-10-05', 300), n('a', '2026-10-06', 540), n('a', '2026-10-07', 420), n('a', '2026-10-08', 480),
    n('b', '2026-10-05', 450), n('b', '2026-10-06', 460), n('b', '2026-10-07', 455),
    n('c', '2026-10-05', 100), n('c', '2026-10-06', 600), // only two nights: left out
    n('a', '2026-10-20', 1), // outside the period
  ]

  it('ranks by spread, most first, and ignores members with too few nights', () => {
    const rows = mostBox(members, nights, 'duration', '2026-10-05', '2026-10-11')
    expect(rows.map((r) => r.name)).toEqual(['Alex', 'Bo'])
    expect(rows[0].value).toBeCloseTo(stdDev([300, 540, 420, 480]))
    expect(rows[0]).toMatchObject({ min: 300, max: 540 })
  })

  it('uses the chosen metric and skips nights without it', () => {
    const scored = [n('a', '2026-10-05', 480, 90), n('a', '2026-10-06', 480, 70), n('a', '2026-10-07', 480, 50), n('a', '2026-10-08', 480, null)]
    const rows = mostBox(members, scored, 'score', '2026-10-05', '2026-10-11')
    expect(rows).toHaveLength(1)
    expect(rows[0].value).toBeCloseTo(stdDev([90, 70, 50]))
    expect(rows[0]).toMatchObject({ min: 50, max: 90 })
    expect(mostBox(members, scored, 'restorative', '2026-10-05', '2026-10-11')).toEqual([])
  })

  it('breaks ties by name', () => {
    const tied = [
      n('b', '2026-10-05', 400), n('b', '2026-10-06', 500), n('b', '2026-10-07', 450),
      n('a', '2026-10-05', 400), n('a', '2026-10-06', 500), n('a', '2026-10-07', 450),
    ]
    expect(mostBox(members, tied, 'duration', '2026-10-05', '2026-10-11').map((r) => r.name)).toEqual(['Alex', 'Bo'])
  })
})

describe('currentStreaks', () => {
  /** Consecutive nights ending on `end`. */
  const run = (user: string, end: string, durs: number[]) => durs.map((d, i) => n(user, addDays(end, i - durs.length + 1), d))
  const top = (nights: StatsNight[], today: string) => topTied(currentStreaks(members, nights, 480, today)).map((r) => [r.name, r.value])

  it('prefers a shorter run that is still going over a longer one that ended', () => {
    const nights = [...run('a', '2026-12-27', [500, 500, 500, 400]), ...run('b', '2026-12-27', [300, 300, 480, 490])]
    expect(top(nights, '2026-12-27')).toEqual([['Bo', 2]])
  })

  it('carries across weeks, months and years', () => {
    // 2027-01-04 is a Monday, the first day of a new week
    expect(top(run('a', '2027-01-04', Array(20).fill(485)), '2027-01-04')).toEqual([['Alex', 20]])
  })

  it('keeps the run while tonight has not synced, but not after a missed night', () => {
    const nights = run('a', '2026-12-26', [500, 500, 500])
    expect(top(nights, '2026-12-27')).toEqual([['Alex', 3]])
    expect(currentStreaks(members, nights, 480, '2026-12-28')[0].value).toBe(0)
    const gap = [...run('a', '2026-12-24', [500, 500]), ...run('a', '2026-12-27', [500, 500])]
    expect(top(gap, '2026-12-27')).toEqual([['Alex', 2]])
  })

  it('returns everyone who shares the longest run', () => {
    const nights = [...run('c', '2026-12-27', [500, 500]), ...run('a', '2026-12-26', [500, 500]), ...run('b', '2026-12-27', [500])]
    expect(top(nights, '2026-12-27')).toEqual([['Alex', 2], ['Cam', 2]])
    expect(topTied([])).toEqual([])
  })
})

describe('joinNames', () => {
  it('reads as a list', () => {
    expect(joinNames(['A'])).toBe('A')
    expect(joinNames(['A', 'B'])).toBe('A and B')
    expect(joinNames(['A', 'B', 'C'])).toBe('A, B and C')
  })
})

describe('formatSpread', () => {
  it('formats minutes and scores', () => {
    expect(formatSpread('duration', 42.4)).toBe('42m')
    expect(formatSpread('duration', 72)).toBe('1h 12m')
    expect(formatSpread('score', 4.234)).toBe('4.2')
  })
})

describe('extremeWindow', () => {
  const days = (from: string, vals: (number | null)[]): StatsNight[] =>
    vals.flatMap((v, i) => (v == null ? [] : [{ user_id: 'a', night_date: addDays(from, i), duration_min: v, restorative_min: null, sleep_score: null }]))
  // 14 days: a weak week (400) followed by a strong week (500)
  const series = days('2026-10-01', [...Array(7).fill(400), ...Array(7).fill(500)])

  it('finds the best and worst run of consecutive days', () => {
    const best = extremeWindow(series, 'duration', 7, 'best')!
    expect(best).toMatchObject({ start: '2026-10-08', end: '2026-10-14', avg: 500, nights: 7, days: 7 })
    expect(extremeWindow(series, 'duration', 7, 'worst')).toMatchObject({ start: '2026-10-01', end: '2026-10-07', avg: 400 })
  })

  it('is not tied to calendar weeks', () => {
    const w = extremeWindow(days('2026-10-01', [400, 400, 400, 500, 500, 500, 500, 500, 500, 500]), 'duration', 7, 'best')!
    expect(w.start).toBe('2026-10-04')
  })

  it('tolerates a few missing nights but not many', () => {
    const gappy = days('2026-10-01', [500, 500, null, 500, 500, 500, 500]) // 6 of 7
    expect(extremeWindow(gappy, 'duration', 7, 'best')).toMatchObject({ nights: 6, avg: 500 })
    expect(extremeWindow(days('2026-10-01', [500, null, null, 500, 500, 500, 500]), 'duration', 7, 'best')).toBeNull() // 5 of 7
  })

  it('needs enough history, a value for the metric, and prefers the latest on ties', () => {
    expect(extremeWindow(series, 'duration', 30, 'best')).toBeNull()
    expect(extremeWindow(series, 'score', 7, 'best')).toBeNull()
    expect(extremeWindow(days('2026-10-01', Array(10).fill(480)), 'duration', 7, 'best')!.end).toBe('2026-10-10')
  })
})
