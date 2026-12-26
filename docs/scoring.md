# Sleep scoring

Formulas live in `packages/core/src/score/` (one file per formula, registered in `index.ts`). Each takes a night, the
user's earlier nights and a context (timezone, goal) and returns a score, band and per-part breakdown. They run in
the browser, so changing a formula needs no migration or re-ingest. Today shows the breakdown for the latest night.

Inputs per night: `sleep_start`, `sleep_end`, `duration_min`, `timezone`, plus `awake_min` and `wake_count`, which ingest
derives from Apple's explicit Awake segments. Manual entries have no awake data, so they get no score.

## Formula 1: Apple-style (`apple.ts`)

Apple's own page confirms only: 0-100, **duration 50 + bedtime consistency 30 + interruptions 20**, bedtime is
sleep onset compared with the **previous 13 nights**, interruptions look at how often and how long you were awake,
and the bands (watchOS 26.2): 0-40 Very low, 41-60 Low, 61-80 OK, 81-95 High, 96-100 Very high.
([Apple Watch guide](https://support.apple.com/guide/watch/view-your-sleep-score-apded441a669/watchos),
[MacRumors on the band change](https://www.macrumors.com/2025/11/04/watchos-26-2-updates-sleep-score-ranges/))

The curves inside each part are not published, so they were **fitted to Apple's own scores**: 102 nights (2026-07-01 to
2026-10-11) of points, plus 31 nights (2026-11-26 to 2026-12-26) where we also read the inputs Apple shows next to each
part ("6h 22m", "25m earlier than average", "4 wake-ups, 6m total"). One person, one Apple Watch.

The second set showed that most of the old error was in **how we counted**, not in the curves. Given Apple's inputs, the
points are a fixed function of them.

### Counting like Apple (ingest, migration `20261226115543`)

| Input | Rule |
| --- | --- |
| Wake-ups, minutes awake | Each Awake segment inside the night, with start and end **rounded to the minute**. One that rounds to 0 min doesn't count. A blip (under 45 s, same stage before and after) doesn't count either. |
| Minutes asleep | End rounded up to the minute, minus onset rounded down, minus the gaps counted as above. |
| Bedtime | Onset with the seconds dropped, minus the **mean** of the previous 13 calendar days' onsets **in the same IANA zone**. |

All of these match what the Health app displays on 30 of 30 nights (the 31st, 9 Dec, was never ingested). A gap with no
Awake segment is not a wake-up. "Same zone" means the same zone *name*: a Melbourne trip restarts the baseline for someone
from Sydney although the clocks agree. The zone comes from `HKTimeZone` on each sample, which the native app sends as `tz`.

### Points

Each part is a whole number and the total is their sum.

| Part | Rule | Exact |
| --- | --- | --- |
| Duration (50) | Lookup on minutes asleep, rounded down: 8h = 50, 7h30 = 47, 7h = 46, 6h30 = 41, 6h = 36, 5h = 28, 4h = 21, 2h = 2. Oversleeping not penalised. | 127/130 |
| Bedtime (30) | Later: free up to 16.5 min, then 1 point per 4.45 min. Earlier: free up to 60 min, then 1 point per 10 min, at most 6. Rounded. | 122/130 |
| Interruptions (20) | The lower of: by wake-ups (0-2 = 20, 3-4 = 19, 5 = 18, 6 = 16, 7 = 14, 8 = 13, 9 = 11, 11 = 7), and by minutes awake (23.25 minus a quarter of the minutes, rounded down). | 128/130 |

Total score: **119 of 130 nights exact**, 125 within 1 point (before: 68 exact, 106 within 1). The recent 30 nights are all
exact; they were part of the fit, so as a check the curves were also fitted on the old nights alone, which got bedtime right
on 30 of the recent 30, duration on 26 and wake-ups on 27.

Known misses and caveats:

- 09-12 to 09-24: seven misses. 09-10 and 09-11 were split or afternoon sessions that Apple treats differently (it scored 50/50
  on both), and they sit in the baseline of the nights after them. Those two nights are left out of all counts, and so is 12-09.
- 07-08, 08-26: under 4h asleep, 1 point off. Few nights are that short, and Apple's note on 12-09 ("Not enough REM and Deep")
  hints that stages matter there. 09-15 (3h asleep, 23 min awake) got 0 for interruptions from Apple; we give 14.
- 09-06: Apple gave 19 for 6 wake-ups; every other 6-wake-up night got 16.
- 10 and 12+ wake-ups were never seen, and more than 20 min awake only a handful of times.
- Health exports stamp every sample with the *current* UTC offset. Convert with `HKTimeZone`, not the offset.
- Ingest keeps only the longest session per date; naps are deliberately not modelled.
- Nights keep their old counts until they sync again. The native app re-sends the whole history once after updating.
- Android (Health Connect) sends no zone, so nights there use the profile timezone.

To keep improving: open Sleep Score -> Show in Graphs -> M in the Health app, tap a night, and compare its inputs and points
with ours. If the inputs differ, fix ingest; if only the points differ, edit the constants in `apple.ts`.
The scripts in `tools/score-fit/` are from the first fit and still use the old counting.

## Not built yet

- The score is computed in the browser (and again in the Discord Edge Function from the same code), never stored.
  `sleep_nights.score` is only filled by manual entries and is not used for ranking.
- A formula picker (only one formula exists).

## Devices and comparability

Ingest writes `awake_min = 0` and `wake_count = 0` when a night has no Awake segments, so phone-only Health data
(no sleep stages) gets full marks for interruptions. Scores from different devices are therefore not directly
comparable. Group owners/admins decide which device types may rank for each podium metric (Group -> "Who counts for
podiums"); records keep Watch and Non-Watch in separate divisions. See `docs/records.md`.
