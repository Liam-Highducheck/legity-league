/** Weekly Claude plan usage per person, pushed from their Claude Code status line (see docs/claude-usage.md). */

export interface UsageWeek {
  /** ISO timestamp the weekly window resets (its end). */
  week_ends_at: string
  /** Highest percentage of the weekly limit seen in that window, 0-100. */
  pct: number
}

export interface UsageSummary {
  /** The window still running, if the person has reported in it. */
  current: UsageWeek | null
  /** The window that ended within the last 7 days. */
  lastWeek: UsageWeek | null
  /** Mean of completed windows that ended in the last 28 days, and how many went into it. */
  avg4: { value: number; weeks: number } | null
  /** Mean of every completed window, and how many went into it. */
  lifetime: { value: number; weeks: number } | null
}

const DAY = 86_400_000
const mean = (rows: UsageWeek[]) => (rows.length ? { value: rows.reduce((a, r) => a + r.pct, 0) / rows.length, weeks: rows.length } : null)

export function summarizeUsage(rows: UsageWeek[], now: Date = new Date()): UsageSummary {
  const t = now.getTime()
  const ends = (r: UsageWeek) => new Date(r.week_ends_at).getTime()
  const sorted = [...rows].sort((a, b) => ends(b) - ends(a))
  const current = sorted.filter((r) => ends(r) > t).at(-1) ?? null
  const done = sorted.filter((r) => ends(r) <= t)
  return {
    current,
    lastWeek: done.find((r) => ends(r) > t - 7 * DAY) ?? null,
    avg4: mean(done.filter((r) => ends(r) > t - 28 * DAY)),
    lifetime: mean(done),
  }
}

export const formatUsagePct = (v: number) => `${Math.round(v)}%`
