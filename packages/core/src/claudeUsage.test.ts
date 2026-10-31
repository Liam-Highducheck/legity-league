import { describe, expect, it } from 'vitest'
import { summarizeUsage } from './claudeUsage.ts'

const now = new Date('2026-11-01T00:00:00Z')
const w = (end: string, pct: number) => ({ week_ends_at: end, pct })

describe('summarizeUsage', () => {
  it('is empty with no data', () => {
    expect(summarizeUsage([], now)).toEqual({ current: null, lastWeek: null, avg4: null, lifetime: null })
  })

  it('splits current, last week and averages', () => {
    const s = summarizeUsage([
      w('2026-11-04T00:00:00Z', 30),
      w('2026-10-28T00:00:00Z', 80),
      w('2026-10-21T00:00:00Z', 60),
      w('2026-10-14T00:00:00Z', 40),
      w('2026-10-07T00:00:00Z', 20),
      w('2026-09-01T00:00:00Z', 100),
    ], now)
    expect(s.current?.pct).toBe(30)
    expect(s.lastWeek?.pct).toBe(80)
    expect(s.avg4).toEqual({ value: 50, weeks: 4 })
    expect(s.lifetime).toEqual({ value: 60, weeks: 5 })
  })

  it('has no last week when the latest finished window is older than 7 days', () => {
    const s = summarizeUsage([w('2026-10-20T00:00:00Z', 50)], now)
    expect(s.lastWeek).toBeNull()
    expect(s.avg4?.value).toBe(50)
  })
})
