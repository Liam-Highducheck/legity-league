import { describe, expect, it } from 'vitest'
import { grab, inArc, minuteAt, sleepMinutes, snap, validSleep, wrapDelta } from './dial'

describe('sleep dial maths', () => {
  it('maps points to clock minutes with 12am at the top, clockwise', () => {
    expect(minuteAt(0, -10)).toBeCloseTo(0)
    expect(minuteAt(10, 0)).toBeCloseTo(360) // 6am on the right
    expect(minuteAt(0, 10)).toBeCloseTo(720) // 12pm at the bottom
    expect(minuteAt(-10, 0)).toBeCloseTo(1080) // 6pm on the left
  })
  it('snaps to 5 minutes and wraps midnight', () => {
    expect(snap(1002)).toBe(1000)
    expect(snap(1438)).toBe(0)
  })
  it('takes the short way round for deltas', () => {
    expect(wrapDelta(1430, 10)).toBe(20)
    expect(wrapDelta(10, 1430)).toBe(-20)
  })
  it('measures sleep across midnight', () => {
    expect(sleepMinutes(22 * 60 + 5, 6 * 60 + 25)).toBe(8 * 60 + 20)
  })
  it('knows what is on the arc', () => {
    const bed = 22 * 60
    const wake = 6 * 60
    expect(inArc(0, bed, wake)).toBe(true)
    expect(inArc(12 * 60, bed, wake)).toBe(false)
  })
  it('limits schedules to 1-16 hours', () => {
    expect(validSleep(0, 30)).toBe(false)
    expect(validSleep(0, 8 * 60)).toBe(true)
    expect(validSleep(0, 17 * 60)).toBe(false)
  })
  it('grabs handles before the body', () => {
    const bed = 22 * 60
    const wake = 6 * 60
    expect(grab(bed + 5, bed, wake, 20)).toBe('bed')
    expect(grab(wake - 5, bed, wake, 20)).toBe('wake')
    expect(grab(2 * 60, bed, wake, 20)).toBe('move')
    expect(grab(12 * 60, bed, wake, 20)).toBe(null)
  })
})
