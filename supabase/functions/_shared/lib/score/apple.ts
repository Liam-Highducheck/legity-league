// GENERATED from packages/core/src/score/apple.ts by scripts/sync-shared.mjs. Do not edit here: change the source and run
//   node scripts/sync-shared.mjs
import type { ScoreFormula, ScoreNight, ScorePart } from './types.ts'
import { onsetFromNoon } from './time.ts'

/**
 * Apple-style sleep score (watchOS 26 / iOS 26), 0-100:
 *   duration 50 + bedtime consistency 30 + interruptions 20.
 * Apple publishes only those weights, the 13-night bedtime window and the bands. The curves inside each
 * part were fitted to real Apple scores (docs/scoring.md); tweak the constants here, nothing else depends on them.
 */

export const APPLE_BANDS = [
  { min: 96, label: 'Very high' },
  { min: 81, label: 'High' },
  { min: 61, label: 'OK' },
  { min: 41, label: 'Low' },
  { min: 0, label: 'Very low' },
] as const

// Every part is a whole number of points, and the total is exactly their sum.

// ---- duration (50) ----
// [minutes short of the goal, points], linear in between and rounded DOWN. Apple's curve isn't a simple formula; these
// knots reproduce 127 of 130 nights. Fewer than 4h asleep is thinly sampled. Oversleeping is not penalised.
const DURATION_POINTS: [number, number][] = [
  [0, 50],
  [30, 47.95],
  [60, 46],
  [72, 43.9],
  [90, 41],
  [120, 36.27],
  [180, 28.36],
  [240, 21.5],
  [300, 15],
  [360, 2],
]

function durationPoints(minutesShort: number): number {
  const t = DURATION_POINTS
  if (minutesShort <= 0) return 50
  for (let i = 1; i < t.length; i++) {
    if (minutesShort <= t[i][0]) {
      const [x0, y0] = t[i - 1]
      const [x1, y1] = t[i]
      return Math.floor(y0 + ((y1 - y0) * (minutesShort - x0)) / (x1 - x0) + 1e-9)
    }
  }
  return 0
}

// ---- bedtime consistency (30) ----
// Confirmed against Apple's own "offset from average" on trip nights: the baseline is the mean sleep onset of the
// nights in the previous 13 calendar days that were slept in the SAME timezone (so a trip starts a fresh baseline).
export const BEDTIME_WINDOW_DAYS = 13
/** Minutes after noon (so 18:00 = 360): onsets earlier than this don't count as a night for the baseline. */
const AFTERNOON_ONSET_CUTOFF = 360
/** About 16 min later than the baseline is free, then 1 point per 4.45 min (60 late = 10, 150 late = 30). */
const LATE_FREE_MIN = 16.5
const LATE_LOSS_PER_MIN = 1 / 4.45
/** Up to 60 min earlier is free, then 1 point per 10 min, at most 6. */
const EARLY_FREE_MIN = 60
const EARLY_LOSS_PER_MIN = 0.1
const EARLY_LOSS_MAX = 6

// ---- interruptions (20) ----
// The lower of two scores: one from how many times you woke, one from how long you were awake. Both inputs have to be
// counted the way Apple does (whole minutes, tiny blips skipped); ingest does that, see docs/scoring.md.
/** Points by number of wake-ups. 10 and 12+ were never observed: 10 is interpolated, 12+ continues at 2 per wake-up. */
const WAKE_POINTS = [20, 20, 20, 19, 19, 18, 16, 14, 13, 11, 9, 7]
/** 1 point per 4 min awake: 17 min = 19, 45 min = 12, 60 min = 8. */
const AWAKE_POINTS_AT_ZERO = 23.25
const AWAKE_MIN_PER_POINT = 4

/** The interruptions part (0-20, whole points) from a night's wake-ups and awake minutes. */
export function interruptionPoints(wakeCount: number, awakeMin: number): { points: number } {
  const last = WAKE_POINTS.length - 1
  const byCount = wakeCount <= last ? WAKE_POINTS[wakeCount] : WAKE_POINTS[last] - 2 * (wakeCount - last)
  const byMinutes = Math.floor(AWAKE_POINTS_AT_ZERO - awakeMin / AWAKE_MIN_PER_POINT)
  return { points: Math.max(0, Math.min(byCount, byMinutes)) }
}

function addDaysISO(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

function hm(min: number): string {
  const m = Math.round(Math.abs(min))
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`
}

export const appleScore: ScoreFormula = {
  id: 'apple',
  name: 'Apple-style',
  description: 'Duration 50 + bedtime consistency 30 + interruptions 20, fitted to Apple’s Sleep Score.',
  compute(night: ScoreNight, history: ScoreNight[], ctx) {
    if (!night.sleep_start || night.awake_min == null || night.wake_count == null) return null
    const caveats: string[] = []

    // duration
    const short = Math.max(0, ctx.goalMin - night.duration_min)
    const durationPts = durationPoints(short)
    const duration: ScorePart = {
      key: 'duration',
      label: 'Duration',
      max: 50,
      points: durationPts,
      note: short === 0 ? 'Goal met' : `${hm(short)} under your ${hm(ctx.goalMin)} goal`,
    }

    // bedtime consistency
    const tzOf = (n: ScoreNight) => n.timezone || ctx.timezone
    const tz = tzOf(night)
    const windowStart = addDaysISO(night.night_date, -BEDTIME_WINDOW_DAYS)
    // Nights that start in the afternoon (a nap-like session) are ignored for the baseline: fitted, since one such
    // night otherwise throws off the next two weeks of scores.
    const inWindow = history.filter(
      (h) =>
        h.sleep_start &&
        h.night_date < night.night_date &&
        h.night_date >= windowStart &&
        onsetFromNoon(h.sleep_start, tzOf(h)) >= AFTERNOON_ONSET_CUTOFF,
    )
    // First night in a new timezone: nothing to compare with there yet, so fall back to the other nights.
    const sameTz = inWindow.filter((h) => tzOf(h) === tz)
    const prior = sameTz.length ? sameTz : inWindow
    let bedtimePts = 30
    let bedtimeNote = 'Same time as usual'
    if (prior.length === 0) {
      bedtimeNote = 'No earlier nights to compare with'
      caveats.push('Bedtime consistency compares with your previous 13 nights; full marks until there are some.')
    } else {
      const onsets = prior.map((p) => onsetFromNoon(p.sleep_start!, tzOf(p)))
      const baseline = onsets.reduce((a, b) => a + b, 0) / onsets.length
      const delta = onsetFromNoon(night.sleep_start, tz) - baseline // + = later than usual
      if (delta > LATE_FREE_MIN) {
        bedtimePts = Math.round(Math.max(0, 30 - (delta - LATE_FREE_MIN) * LATE_LOSS_PER_MIN))
        bedtimeNote = `${hm(delta)} later than usual`
      } else if (delta < -EARLY_FREE_MIN) {
        bedtimePts = Math.round(30 - Math.min(EARLY_LOSS_MAX, (-delta - EARLY_FREE_MIN) * EARLY_LOSS_PER_MIN))
        bedtimeNote = `${hm(-delta)} earlier than usual`
      } else if (Math.abs(delta) > 5) {
        bedtimeNote = `${hm(Math.abs(delta))} ${delta > 0 ? 'later' : 'earlier'} than usual, within range`
      }
    }
    const bedtime: ScorePart = { key: 'bedtime', label: 'Bedtime', max: 30, points: bedtimePts, note: bedtimeNote }

    // interruptions
    const { points: interruptionsPts } = interruptionPoints(night.wake_count, night.awake_min)
    const interruptions: ScorePart = {
      key: 'interruptions',
      label: 'Interruptions',
      max: 20,
      points: interruptionsPts,
      note:
        interruptionsPts === 20
          ? 'Barely woke'
          : `${night.wake_count} wake${night.wake_count === 1 ? '' : 's'}, ${hm(night.awake_min)} awake`,
    }

    const parts = [duration, bedtime, interruptions]
    const score = parts.reduce((s, p) => s + p.points, 0)
    const band = APPLE_BANDS.find((b) => score >= b.min)!.label
    return { score, band, parts, caveats }
  },
}
