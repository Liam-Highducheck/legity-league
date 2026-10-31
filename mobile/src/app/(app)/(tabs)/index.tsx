import { useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useQueryClient } from '@tanstack/react-query'
import { ChevronRight, Crown, DatabaseBackup, RefreshCw } from 'lucide-react-native'
import { addDays, formatDay, todayISO } from '@legity/core/dates'
import { formatDuration, formatMetric } from '@legity/core/format'
import { periodRange } from '@legity/core/periods'
import { daysSince } from '@legity/core/coverage'
import { LONG_SLEEP_MIN, leaderboard, nightsAtLeast } from '@legity/core/stats'
import { useGroup } from '@legity/data/group'
import { useBlackout } from '@legity/data/useBlackout'
import { useGroupNights, useMyNights, useProfile, useRoster } from '@legity/data/queries'
import { useUserId } from '@legity/data/auth'
import { BlackoutCard } from '../../../components/BlackoutCard'
import { SleepScoreCard } from '../../../components/SleepScoreCard'
import { GroupSwitcher } from '../../../components/GroupSwitcher'
import { BigNum, Button, Card, Chip, ChipText, Chips, ErrorText, Notice, Row, Screen, Spinner, T } from '../../../components/ui'
import { useColors } from '../../../lib/theme'
import { manualSync } from '../../../lib/healthSync'
import { HEALTH_NAME } from '../../../lib/health'
import { isSyncing, onSyncing } from '../../../lib/syncState'

function greeting(): string {
  const h = new Date().getHours()
  if (h < 5) return 'Still up?'
  if (h < 12) return 'Good morning'
  if (h < 18) return 'Good afternoon'
  return 'Good evening'
}

export default function Today() {
  const router = useRouter()
  const c = useColors()
  const qc = useQueryClient()
  const uid = useUserId()
  const { group } = useGroup()
  const profile = useProfile()
  const blackout = useBlackout()
  const [syncing, setSyncing] = useState<'sync' | 'backfill' | null>(null)
  const [syncError, setSyncError] = useState<unknown>(null)
  const [autoSyncing, setAutoSyncing] = useState(isSyncing)
  useEffect(() => onSyncing(setAutoSyncing), [])

  const tz = profile.data?.timezone
  const today = todayISO(tz)
  const week = periodRange('week', 0, tz)
  const mine = useMyNights(addDays(today, -30), today)
  const roster = useRoster(group?.id)
  const weekNights = useGroupNights(group?.id, week.start, week.end)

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
      <Screen tabs>
        <Spinner />
      </Screen>
    )
  }

  const nights = mine.data ?? []
  const latest = nights[nights.length - 1]
  const prior = nights.slice(-8, -1)
  const priorAvg = prior.length ? prior.reduce((s, n) => s + n.duration_min, 0) / prior.length : null
  const delta = latest && priorAvg != null ? latest.duration_min - priorAvg : null

  const members = (roster.data ?? []).map((m) => ({ user_id: m.user_id, name: m.display_name }))
  const board = leaderboard(members, weekNights.data ?? [], 'duration', week.start, week.end)
  const ranked = board.filter((r) => r.avg != null)
  const myRank = ranked.findIndex((r) => r.user_id === uid)
  const leader = ranked[0]
  // Last night's board: nights are keyed by wake-up date, so "today" holds the night that just ended.
  const dayRanked = leaderboard(members, weekNights.data ?? [], 'duration', today, today).filter((r) => r.avg != null)
  const myDayRank = dayRanked.findIndex((r) => r.user_id === uid)
  const dayRows = dayRanked.slice(0, 3)
  const medal = [c.gold, c.silver, c.bronze]
  const longNights = nightsAtLeast(members, weekNights.data ?? [], LONG_SLEEP_MIN, week.start, week.end)[0]

  return (
    <Screen
      tabs
      refreshing={mine.isRefetching}
      onRefresh={() => {
        void qc.invalidateQueries({ queryKey: ['my-nights'] })
        void qc.invalidateQueries({ queryKey: ['group-nights'] })
      }}
    >
      <Row between>
        <View>
          <T muted>{greeting()},</T>
          <Text style={{ color: c.text, fontSize: 28, fontWeight: '700', letterSpacing: -0.56 }}>{profile.data.display_name}</Text>
        </View>
        <GroupSwitcher />
      </Row>
      {autoSyncing && !syncing && <T muted small>Syncing from {HEALTH_NAME}…</T>}

      {latest ? (
        <Card hero gap={10}>
          <T muted small>{latest.night_date === today ? 'Last night' : `Night ending ${formatDay(latest.night_date)}`}</T>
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
          {latest.night_date !== today && (
            <Row between>
              <T muted small style={{ flex: 1 }}>Today&apos;s sleep hasn&apos;t synced yet.</T>
              <Button title="Sync now" small variant="secondary" icon={RefreshCw} busy={syncing === 'sync'} onPress={() => sync('sync')} />
            </Row>
          )}
        </Card>
      ) : (
        <Card hero gap={10}>
          <T bold>No sleep yet</T>
          <T muted>Sync from {HEALTH_NAME} to get your nights on the board.</T>
          <Button title={`Sync from ${HEALTH_NAME}`} icon={RefreshCw} busy={syncing === 'sync'} onPress={() => sync('sync')} />
        </Card>
      )}

      <ErrorText error={syncError} />

      {latest && daysSince(latest.night_date, today) > 5 && (
        <Notice>
          <T small>
            Your last synced night was <T small bold>{daysSince(latest.night_date, today)} days ago</T>. Catch up with Backfill to
            recover the nights in between.
          </T>
          <Row>
            <Button title="Run Backfill" small icon={DatabaseBackup} busy={syncing === 'backfill'} onPress={() => sync('backfill')} />
            <Button title="Details" small variant="secondary" onPress={() => router.push('/me/devices')} />
          </Row>
        </Notice>
      )}

      {latest && <SleepScoreCard night={latest} history={nights} timezone={tz ?? 'UTC'} />}

      {!group ? (
        <Card title="Compete with friends" gap={10}>
          <T muted>Join a league with an invite code, or start your own, to see rankings and records.</T>
          <Button title="Find your league" onPress={() => router.push('/league')} />
        </Card>
      ) : blackout.active ? (
        <BlackoutCard state={blackout} />
      ) : (
        <>
        <Card title={`Last night · ${group?.name ?? ''}`} gap={8}>
          {dayRanked.length ? (
            <>
              {dayRows.map((r, i) => (
                <View key={r.user_id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <Text style={{ width: 20, color: medal[i], fontWeight: '700', fontSize: 16 }}>{i + 1}</Text>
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
              {myDayRank < 0 && <T muted small>Sync last night to get on the board.</T>}
            </>
          ) : (
            <T muted>Nobody&apos;s night has synced yet.</T>
          )}
        </Card>
        <Card title={`This week · ${group?.name ?? ''}`}>
          {leader ? (
            <View style={{ gap: 8 }}>
              <Text style={{ color: c.text, fontSize: 16, lineHeight: 22 }}>
                <Crown size={18} color={c.gold} /> <Text style={{ fontWeight: '600' }}>{leader.name}</Text> leads with{' '}
                <Text style={{ fontWeight: '600' }}>{formatMetric('duration', leader.avg)}</Text> avg
              </Text>
              {myRank >= 0 ? (
                <T muted>
                  You&apos;re <T bold>#{myRank + 1}</T> of {ranked.length}
                </T>
              ) : (
                <T muted>Sync a night to get on the board.</T>
              )}
              {longNights && longNights.value > 0 && (
                <T muted small>
                  Most 8h+ nights: {longNights.name} ({longNights.value})
                </T>
              )}
            </View>
          ) : (
            <T muted>No nights logged this week yet.</T>
          )}
          <Text onPress={() => router.push('/league')} style={{ color: c.accent, fontSize: 13, marginTop: 10 }}>
            Full rankings <ChevronRight size={14} color={c.accent} />
          </Text>
        </Card>
        </>
      )}

    </Screen>
  )
}
