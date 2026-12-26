import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from './client'
import { useUserId } from './auth'
import type { ForcedBlackout } from '@legity/core/blackout'
import type { UsageWeek } from '@legity/core/claudeUsage'
import { addDays } from '@legity/core/dates'
import { SCORE_HISTORY_DAYS, scoreNights } from '@legity/core/score'
import { NIGHT_COLUMNS, NIGHT_COLUMNS_BASE } from '@legity/core/league/columns'
import { untyped } from './client'
import type { Member, MyGroup, Profile, Role, SleepNight, StoredNight } from '@legity/core/types'
import type { TablesUpdate } from '@legity/core/database.types'

export function unwrap<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message)
  return res.data as T
}

// ---- profile ----------------------------------------------------------------

export function useProfile() {
  const uid = useUserId()
  return useQuery({
    queryKey: ['profile', uid],
    queryFn: async (): Promise<Profile> =>
      unwrap(await supabase.from('profiles').select('*').eq('id', uid).single()),
  })
}

export function useUpdateProfile() {
  const uid = useUserId()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (patch: TablesUpdate<'profiles'>) => {
      unwrap(await supabase.from('profiles').update(patch).eq('id', uid).select('id').single())
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['profile', uid] }),
  })
}

export function useForcedBlackout() {
  return useQuery({
    queryKey: ['app_config', 'forced_blackout'],
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<ForcedBlackout | null> => {
      const res = await supabase.from('app_config').select('value').eq('key', 'forced_blackout').maybeSingle()
      if (res.error) throw new Error(res.error.message)
      return (res.data?.value as unknown as ForcedBlackout) ?? null
    },
  })
}

// ---- groups -----------------------------------------------------------------

export function useMyGroups() {
  const uid = useUserId()
  return useQuery({
    queryKey: ['groups', uid],
    queryFn: async (): Promise<MyGroup[]> => {
      const rows = unwrap(
        await supabase.from('group_members').select('role, groups(id, name, blackout_enabled, blackout_start, blackout_end)').eq('user_id', uid),
      )
      return rows
        .filter((r) => r.groups)
        .map((r) => ({
          id: r.groups!.id,
          name: r.groups!.name,
          role: r.role as Role,
          blackout: {
            enabled: r.groups!.blackout_enabled,
            start: r.groups!.blackout_start,
            end: r.groups!.blackout_end,
          },
        }))
        .sort((a, b) => a.name.localeCompare(b.name))
    },
  })
}

export function useRoster(groupId: string | undefined) {
  return useQuery({
    queryKey: ['roster', groupId],
    enabled: !!groupId,
    queryFn: async (): Promise<Member[]> => {
      const rows = unwrap(
        await supabase
          .from('group_members')
          .select('user_id, role, joined_at, profiles(display_name, full_name, target_bedtime)')
          .eq('group_id', groupId!),
      )
      return rows
        .map((r) => ({
          user_id: r.user_id,
          role: r.role as Role,
          joined_at: r.joined_at,
          display_name: r.profiles?.display_name ?? 'Unknown',
          full_name: r.profiles?.full_name ?? null,
          target_bedtime: r.profiles?.target_bedtime ?? null,
        }))
        .sort((a, b) => a.display_name.localeCompare(b.display_name))
    },
  })
}

// Whether sleep_nights has the device_class column yet (null = not known). Learned from the first failed select.
let hasDeviceClass: boolean | null = null

async function fetchNightPages(userIds: string[], fetchStart: string | undefined, end: string | undefined, columns: string): Promise<StoredNight[]> {
  const size = 1000
  const page = (from: number, count: boolean) => {
    let q = untyped
      .from('sleep_nights')
      .select(columns, count ? { count: 'exact' } : undefined)
      .in('user_id', userIds)
      .order('night_date', { ascending: true })
      .order('user_id', { ascending: true })
      .range(from, from + size - 1)
    if (fetchStart) q = q.gte('night_date', fetchStart)
    if (end) q = q.lte('night_date', end)
    return q
  }
  const first = await page(0, true)
  if (first.error) throw new Error(first.error.message)
  const out = first.data as unknown as StoredNight[]
  const total = first.count ?? out.length
  if (total > size) {
    // Pages are keyed by (night_date, user_id), so the remaining ones can be fetched in parallel.
    const rest = await Promise.all(Array.from({ length: Math.ceil(total / size) - 1 }, (_, i) => page((i + 1) * size, false)))
    for (const r of rest) {
      if (r.error) throw new Error(r.error.message)
      out.push(...(r.data as unknown as StoredNight[]))
    }
  }
  return out
}

async function fetchNights(userIds: string[], start?: string, end?: string): Promise<SleepNight[]> {
  if (userIds.length === 0) return []
  // Fetch a bit before `start` so the first nights in range still have a bedtime baseline to score against.
  const fetchStart = start ? addDays(start, -SCORE_HISTORY_DAYS) : undefined
  let out: StoredNight[]
  try {
    out = await fetchNightPages(userIds, fetchStart, end, hasDeviceClass === false ? NIGHT_COLUMNS_BASE : NIGHT_COLUMNS)
    if (hasDeviceClass === null) hasDeviceClass = true
  } catch (e) {
    // The device_class migration hasn't been applied yet: carry on without it (the league infers it instead).
    if (hasDeviceClass === false || !/device_class/.test(e instanceof Error ? e.message : '')) throw e
    hasDeviceClass = false
    out = await fetchNightPages(userIds, fetchStart, end, NIGHT_COLUMNS_BASE)
  }
  const scored = scoreNights(out)
  return start ? scored.filter((n) => n.night_date >= start) : scored
}

/** Nights for every member of the group; start/end omitted = all time. */
export function useGroupNights(groupId: string | undefined, start?: string, end?: string) {
  const roster = useRoster(groupId)
  const ids = (roster.data ?? []).map((m) => m.user_id)
  return useQuery({
    queryKey: ['group-nights', groupId, ids.join(','), start ?? null, end ?? null],
    enabled: !!groupId && roster.isSuccess,
    queryFn: () => fetchNights(ids, start, end),
    // The all-time load is shared by League, Records and profiles; keep it for a few minutes.
    ...(start ? {} : { staleTime: 5 * 60_000 }),
  })
}

export function useMyNights(start?: string, end?: string) {
  const uid = useUserId()
  return useQuery({
    queryKey: ['my-nights', uid, start ?? null, end ?? null],
    queryFn: () => fetchNights([uid], start, end),
  })
}

/** The earliest night any of these people have logged (null = none yet): how far back day-by-day browsing can go. */
export function useFirstNight(userIds: string[]) {
  return useQuery({
    queryKey: ['first-night', userIds.join(',')],
    enabled: userIds.length > 0,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<string | null> => {
      const res = await supabase
        .from('sleep_nights')
        .select('night_date')
        .in('user_id', userIds)
        .order('night_date', { ascending: true })
        .limit(1)
        .maybeSingle()
      if (res.error) throw new Error(res.error.message)
      return res.data?.night_date ?? null
    },
  })
}

export interface RawSegment { start: string; end: string; stage: 'deep' | 'rem' | 'core' | 'awake' | 'asleep' }

/** The stored stage segments for one of my nights (kept out of the list queries because they are large). */
export function useNightSegments(date: string) {
  const uid = useUserId()
  return useQuery({
    queryKey: ['night-segments', uid, date],
    queryFn: async (): Promise<RawSegment[]> => {
      const res = await supabase.from('sleep_nights').select('raw').eq('user_id', uid).eq('night_date', date).maybeSingle()
      if (res.error) throw new Error(res.error.message)
      const segs = (res.data?.raw as { segments?: RawSegment[] } | null)?.segments
      return Array.isArray(segs) ? segs : []
    },
  })
}

// ---- group management (all via RPC) ------------------------------------------

export function useRpcInvalidate<T, V>(fn: (v: V) => Promise<T>, keys: string[][]) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: () => keys.forEach((k) => qc.invalidateQueries({ queryKey: k })),
  })
}

export function useCreateGroup() {
  return useRpcInvalidate(
    async (name: string) => unwrap(await supabase.rpc('create_group', { p_name: name })) as string,
    [['groups']],
  )
}

export function useJoinGroup() {
  return useRpcInvalidate(
    async (code: string) => unwrap(await supabase.rpc('join_group', { p_code: code })) as string,
    [['groups'], ['roster']],
  )
}

export function useLeaveGroup() {
  return useRpcInvalidate(
    async (groupId: string) => unwrap(await supabase.rpc('leave_group', { p_group_id: groupId })),
    [['groups']],
  )
}

export function useRemoveMember() {
  return useRpcInvalidate(
    async (v: { groupId: string; userId: string }) =>
      unwrap(await supabase.rpc('remove_member', { p_group_id: v.groupId, p_user_id: v.userId })),
    [['roster']],
  )
}

export function useSetMemberRole() {
  return useRpcInvalidate(
    async (v: { groupId: string; userId: string; role: Role }) =>
      unwrap(await supabase.rpc('set_member_role', { p_group_id: v.groupId, p_user_id: v.userId, p_role: v.role })),
    [['roster'], ['groups']],
  )
}

export function useTransferOwnership() {
  return useRpcInvalidate(
    async (v: { groupId: string; userId: string }) =>
      unwrap(await supabase.rpc('transfer_ownership', { p_group_id: v.groupId, p_new_owner: v.userId })),
    [['roster'], ['groups']],
  )
}

export function useRenameGroup() {
  return useRpcInvalidate(
    async (v: { groupId: string; name: string }) => {
      unwrap(await supabase.from('groups').update({ name: v.name.trim() }).eq('id', v.groupId).select('id').single())
    },
    [['groups']],
  )
}

export function useSetGroupBlackout() {
  return useRpcInvalidate(
    async (v: { groupId: string; enabled: boolean; start: string; end: string }) =>
      unwrap(
        await supabase.rpc('set_group_blackout', {
          p_group_id: v.groupId,
          p_enabled: v.enabled,
          p_start: v.start,
          p_end: v.end,
        }),
      ),
    [['groups']],
  )
}

export function useInvites(groupId: string, enabled: boolean) {
  return useQuery({
    queryKey: ['invites', groupId],
    enabled,
    queryFn: async () => {
      const rows = unwrap(
        await supabase
          .from('group_invites')
          .select('id, code, expires_at, max_uses, uses, revoked_at, created_at')
          .eq('group_id', groupId)
          .order('created_at', { ascending: false }),
      )
      return rows
    },
  })
}

export function useCreateInvite() {
  return useRpcInvalidate(
    async (v: { groupId: string; days: number; maxUses: number }) =>
      unwrap(
        await supabase.rpc('create_invite', {
          p_group_id: v.groupId,
          p_expires_in: `${v.days} days`,
          p_max_uses: v.maxUses,
        }),
      ) as string,
    [['invites']],
  )
}

export function useRevokeInvite() {
  return useRpcInvalidate(
    async (id: string) => unwrap(await supabase.rpc('revoke_invite', { p_invite_id: id })),
    [['invites']],
  )
}

// ---- ingest tokens ------------------------------------------------------------

export function useTokens() {
  const uid = useUserId()
  return useQuery({
    queryKey: ['tokens', uid],
    queryFn: async () =>
      unwrap(
        await supabase
          .from('ingest_tokens')
          .select('id, label, token_prefix, created_at, last_used_at, revoked_at')
          .order('created_at', { ascending: false }),
      ),
  })
}

export function useIngestEvents() {
  const uid = useUserId()
  return useQuery({
    queryKey: ['ingest-events', uid],
    queryFn: async () =>
      unwrap(
        await supabase
          .from('ingest_events')
          .select('id, trigger_label, segment_count, nights_written, created_at')
          .order('created_at', { ascending: false })
          .limit(10),
      ),
  })
}

export function useCreateToken() {
  return useRpcInvalidate(
    async (label: string) => unwrap(await supabase.rpc('create_ingest_token', { p_label: label })) as string,
    [['tokens']],
  )
}

export function useRevokeToken() {
  return useRpcInvalidate(
    async (id: string) => unwrap(await supabase.rpc('revoke_ingest_token', { p_token_id: id })),
    [['tokens']],
  )
}

// ---- claude usage -------------------------------------------------------------

/** One person's weekly Claude usage windows (empty if they never connected Claude Code). */
export function useClaudeUsage(userId: string | undefined) {
  return useQuery({
    queryKey: ['claude_usage', userId],
    enabled: !!userId,
    queryFn: async (): Promise<UsageWeek[]> =>
      unwrap(await supabase.from('claude_usage_weeks').select('week_ends_at, pct').eq('user_id', userId!)).map((r) => ({
        week_ends_at: r.week_ends_at,
        pct: Number(r.pct),
      })),
  })
}
