import { memo, useEffect, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useQueryClient } from '@tanstack/react-query'
import { ChevronDown, ChevronRight, ChevronUp, Crown, DatabaseBackup, RefreshCw } from 'lucide-react-native'
import { addDays, formatDay } from '@legity/core/dates'
import { formatDuration, formatMetric, joinNames } from '@legity/core/format'
import { periodRangeAt } from '@legity/core/periods'
import { daysSince } from '@legity/core/coverage'
import { LONG_SLEEP_MIN, leaderboard, nightsAtLeast, topTied } from '@legity/core/stats'
import { useGroup } from '@legity/data/group'
import type { BlackoutState } from '@legity/core/blackout'
import { useGroupNights, useMyNights, useProfile, useRoster } from '@legity/data/queries'
import { useUserId } from '@legity/data/auth'
import { BlackoutCard } from './BlackoutCard'
import { SleepScoreCard } from './SleepScoreCard'
import { GroupSwitcher } from './GroupSwitcher'
import { BigNum, Button, Card, Chip, ChipText, Chips, ErrorText, Notice, Row, Screen, Spinner, T } from './ui'
import { useColors } from '../lib/theme'
import { manualSync } from '../lib/healthSync'
import { HEALTH_NAME } from '../lib/health'
import { isSyncing, onSyncing } from '../lib/syncState'

function greeting(): string {
  const h = new Date().getHours()
  if (h < 5) return 'Still up?'
  if (h < 12) return 'Good morning'
  if (h < 18) return 'Good afternoon'
  return 'Good evening'
}

/**
 * One day of the Today tab. Nights are keyed by wake-up date, so a day shows the night that ended that morning.
 * Today's page falls back to the newest synced night and offers to sync; earlier days show exactly that date.
 */
export const DayPage = memo(function DayPage({ date, today, blackout }: { date: string; today: string; blackout: BlackoutState }) {
  const isToday = date === today
  const router = useRouter()
  const c = useColors()
  const qc = useQueryClient()
  const uid = useUserId()
  const { group } = useGroup()
  const profile = useProfile()
  const [syncing, setSyncing] = useState<'sync' | 'backfill' | null>(null)
  const [syncError, setSyncError] = useState<unknown>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const [autoSyncing, setAutoSyncing] = useState(isSyncing)
  useEffect(() => onSyncing(setAutoSyncing), [])

  const tz = profile.data?.timezone
  const week = periodRangeAt('week', 0, date)
  // Load my nights a month at a time so swiping between days rarely waits, with the 30 days before it for the averages.
  const month = periodRangeAt('month', 0, date)
  const mine = useMyNights(addDays(month.start, -30), month.end)
  const roster = useRoster(group?.id)
  const weekNights = useGroupNights(group?.id, week.start, week.end)

  async function refresh() {
    setRefreshing(true)
    try {
      await Promise.all([qc.invalidateQueries({ queryKey: ['my-nights'] }), qc.invalidateQueries({ queryKey: ['group-nights'] })])
    } finally {
      setRefreshing(false)
    }
  }

  async function sync(kind: 'sync' | 'backfill') {
    setSyncing(kind)
    setSyncError(null)
    try {
      await manualSync(kind === 'sync' ? 7 : 'all', kind === 'sync' ? 'today-prompt' : 'backfill')
      await qc.invalidateQueries({ queryKey: ['my-nights'] })
      await qc.invalidateQueries({ queryKey: ['group-nights'] })
    } catch (e) {
      setSyncError(e)
    } finally {
      setSyncing(null)
    }
  }

  if (!profile.data || mine.isLoading) {
    return (
      <Screen tabs embedded>
        <Spinner />
      </Screen>
    )
  }

  const nights = (mine.data ?? []).filter((n) => n.night_date >= addDays(date, -30) && n.night_date <= date)
  const newest = nights[nights.length - 1]
  const latest = isToday || newest?.night_date === date ? newest : undefined
  const prior = nights.slice(-8, -1)
  const priorAvg = prior.length ? prior.reduce((s, n) => s + n.duration_min, 0) / prior.length : null
  const delta = latest && priorAvg != null ? latest.duration_min - priorAvg : null

  const members = (roster.data ?? []).map((m) => ({ user_id: m.user_id, name: m.display_name }))
  const thisWeek = today <= week.end
  const board = leaderboard(members, weekNights.data ?? [], 'duration', week.start, week.end)
  const ranked = board.filter((r) => r.avg != null)
  const myRank = ranked.findIndex((r) => r.user_id === uid)
  const leader = ranked[0]
  const dayRanked = leaderboard(members, weekNights.data ?? [], 'duration', date, date).filter((r) => r.avg != null)
  const myDayRank = dayRanked.findIndex((r) => r.user_id === uid)
  const dayRows = showAll ? dayRanked : dayRanked.slice(0, 3)
  // The short list is the top three plus me, so there is only something to expand when that leaves someone out.
  const canExpand = dayRanked.length > (myDayRank >= 3 ? 4 : 3)
  const ExpandIcon = showAll ? ChevronUp : ChevronDown
  const medal = [c.gold, c.silver, c.bronze]
  const longNights = topTied(nightsAtLeast(members, weekNights.data ?? [], LONG_SLEEP_MIN, week.start, week.end))

  return (
    <Screen tabs embedded refreshing={refreshing} onRefresh={() => void refresh()}>
      {isToday && (
        <Row between>
          <View>
            <T muted>{greeting()},</T>
            <Text style={{ color: c.text, fontSize: 28, fontWeight: '700', letterSpacing: -0.56 }}>{profile.data.display_name}</Text>
          </View>
          <GroupSwitcher />
        </Row>
      )}
      {isToday && autoSyncing && !syncing && <T muted small>Syncing from {HEALTH_NAME}…</T>}

      {latest ? (
        <Card hero gap={10}>
          <T muted small>{!isToday ? 'Asleep' : latest.night_date === today ? 'Last night' : `Night ending ${formatDay(latest.night_date)}`}</T>
          <BigNum>{formatDuration(latest.duration_min)}</BigNum>
          <Chips>
            {latest.restorative_min != null && (
              <Chip>
                <ChipText label="Restorative" value={formatDuration(latest.restorative_min)} />
              </Chip>
            )}
            {latest.sleep_score != null && (
              <Chip>
                <ChipText label="Score" value={String(latest.sleep_score)} />
              </Chip>
            )}
            {delta != null && (
              <Chip>
                <ChipText
                  value={`${delta >= 0 ? '+' : '−'}${formatDuration(Math.abs(delta))}`}
                  valueColor={delta >= 0 ? c.teal : c.danger}
                />
                <T style={{ fontSize: 14 }}> vs last 7</T>
              </Chip>
            )}
          </Chips>
          {isToday && latest.night_date !== today && (
            <Row between>
              <T muted small style={{ flex: 1 }}>Today&apos;s sleep hasn&apos;t synced yet.</T>
              <Button title="Sync now" small variant="secondary" icon={RefreshCw} busy={syncing === 'sync'} onPress={() => sync('sync')} />
            </Row>
          )}
        </Card>
      ) : mine.error ? (
        <ErrorText error={mine.error} />
      ) : !isToday ? (
        <Card hero>
          <T muted>No sleep recorded.</T>
        </Card>
      ) : (
        <Card hero gap={10}>
          <T bold>No sleep yet</T>
          <T muted>Sync from {HEALTH_NAME} to get your nights on the board.</T>
          <Button title={`Sync from ${HEALTH_NAME}`} icon={RefreshCw} busy={syncing === 'sync'} onPress={() => sync('sync')} />
        </Card>
      )}

      <ErrorText error={syncError} />

      {isToday && latest && daysSince(latest.night_date, today) > 5 && (
        <Notice>
          <T small>
            Your last synced night was <T small bold>{daysSince(latest.night_date, today)} days ago</T>.
          </T>
          <Row>
            <Button title="Import sleep history" small icon={DatabaseBackup} busy={syncing === 'backfill'} onPress={() => sync('backfill')} />
            <Button title="Details" small variant="secondary" onPress={() => router.push('/me/devices')} />
          </Row>
        </Notice>
      )}

      {latest && <SleepScoreCard night={latest} history={nights} timezone={(isToday ? null : latest.timezone) ?? tz ?? 'UTC'} />}

      {!group ? (
        <Card title="Compete with friends" gap={10}>
          <T muted>Join a league with an invite code, or start your own, to see rankings and records.</T>
          <Button title="Find your league" onPress={() => router.push('/league')} />
        </Card>
      ) : blackout.active ? (
        <BlackoutCard state={blackout} />
      ) : (
        <>
        <Card title={`${isToday ? 'Last night' : formatDay(date)} · ${group.name}`} gap={8}>
          {weekNights.isPending ? (
            <Spinner />
          ) : dayRanked.length ? (
            <>
              {dayRows.map((r, i) => (
                <View key={r.user_id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <Text style={{ width: 20, color: medal[i] ?? c.muted, fontWeight: '700', fontSize: 16 }}>{i + 1}</Text>
                  <T bold={r.user_id === uid} style={{ flex: 1 }} color={r.user_id === uid ? c.accent : undefined}>
                    {r.name}
                    {r.user_id === uid ? ' (you)' : ''}
                  </T>
                  <T>{formatMetric('duration', r.avg!)}</T>
                </View>
              ))}
              {myDayRank >= dayRows.length && (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, borderTopWidth: 1, borderTopColor: c.line, paddingTop: 8 }}>
                  <Text style={{ width: 20, color: c.muted, fontWeight: '700', fontSize: 16 }}>{myDayRank + 1}</Text>
                  <T bold style={{ flex: 1 }} color={c.accent}>{dayRanked[myDayRank].name} (you)</T>
                  <T>{formatMetric('duration', dayRanked[myDayRank].avg!)}</T>
                </View>
              )}
              {canExpand && (
                <Pressable
                  onPress={() => setShowAll(!showAll)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: showAll }}
                  style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 4, marginTop: 2, opacity: pressed ? 0.6 : 1 })}
                >
                  <Text style={{ color: c.accent, fontSize: 13 }}>{showAll ? 'Show less' : 'Show all'}</Text>
                  <ExpandIcon size={14} color={c.accent} />
                </Pressable>
              )}
              {isToday && myDayRank < 0 && <T muted small>Sync last night to get on the board.</T>}
            </>
          ) : (
            <T muted>{isToday ? 'Nobody’s night has synced yet.' : 'Nobody logged this night.'}</T>
          )}
        </Card>
        <Card title={`${thisWeek ? 'This week' : week.label} · ${group.name}`}>
          {weekNights.isPending ? (
            <Spinner />
          ) : leader ? (
            <View style={{ gap: 8 }}>
              <Text style={{ color: c.text, fontSize: 16, lineHeight: 22 }}>
                <Crown size={18} color={c.gold} /> <Text style={{ fontWeight: '600' }}>{leader.name}</Text> {thisWeek ? 'leads' : 'led'} with{' '}
                <Text style={{ fontWeight: '600' }}>{formatMetric('duration', leader.avg)}</Text> avg
              </Text>
              {myRank >= 0 ? (
                <T muted>
                  {thisWeek ? 'You’re' : 'You were'} <T bold>#{myRank + 1}</T> of {ranked.length}
                </T>
              ) : (
                thisWeek && <T muted>Sync a night to get on the board.</T>
              )}
              {longNights[0]?.value > 0 && (
                <T muted small>
                  Most 8h+ nights: {joinNames(longNights.map((r) => r.name))} ({longNights[0].value})
                </T>
              )}
            </View>
          ) : (
            <T muted>{thisWeek ? 'No nights logged this week yet.' : 'No nights logged this week.'}</T>
          )}
          <Text
            onPress={() => router.push({ pathname: '/league', params: { kind: 'week', p: week.start } })}
            style={{ color: c.accent, fontSize: 13, marginTop: 10 }}
          >
            Full rankings <ChevronRight size={14} color={c.accent} />
          </Text>
        </Card>
        </>
      )}

    </Screen>
  )
})
