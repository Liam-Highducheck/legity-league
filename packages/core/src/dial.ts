// Maths for the 24-hour sleep dial (bedtime/wake ring): 12am at the top, clockwise, minutes since midnight.

export const DAY_MIN = 1440
export const DIAL_STEP = 5
/** Shortest and longest schedule the dial allows. */
export const DIAL_MIN_SLEEP = 60
export const DIAL_MAX_SLEEP = 16 * 60

export const mod = (n: number, m = DAY_MIN) => ((n % m) + m) % m

/** Minutes since midnight (0-1439) for a point at (dx, dy) from the dial centre, y pointing down. */
export function minuteAt(dx: number, dy: number): number {
  return mod((Math.atan2(dx, -dy) / (2 * Math.PI)) * DAY_MIN)
}

export const snap = (min: number, step = DIAL_STEP) => mod(Math.round(min / step) * step)

/** Signed shortest distance from a to b around the clock, in (-720, 720]. */
export function wrapDelta(a: number, b: number): number {
  const d = mod(b - a)
  return d > DAY_MIN / 2 ? d - DAY_MIN : d
}

/** Minutes slept going clockwise from bed to wake (a full day when they coincide). */
export function sleepMinutes(bed: number, wake: number): number {
  const d = mod(wake - bed)
  return d === 0 ? DAY_MIN : d
}

/** Whether minute m lies on the sleep arc from bed to wake. */
export function inArc(m: number, bed: number, wake: number): boolean {
  return mod(m - bed) <= mod(wake - bed)
}

export const validSleep = (bed: number, wake: number) => {
  const d = mod(wake - bed)
  return d >= DIAL_MIN_SLEEP && d <= DIAL_MAX_SLEEP
}

export type DialPart = 'bed' | 'wake' | 'move'

/**
 * Which part of the arc a touch at minute m grabs: the bed or wake handle when within `reach` minutes of it
 * (nearest wins), otherwise the arc body, otherwise nothing.
 */
export function grab(m: number, bed: number, wake: number, reach: number): DialPart | null {
  const db = Math.abs(wrapDelta(m, bed))
  const dw = Math.abs(wrapDelta(m, wake))
  if (db <= reach && db <= dw) return 'bed'
  if (dw <= reach) return 'wake'
  return inArc(m, bed, wake) ? 'move' : null
}
