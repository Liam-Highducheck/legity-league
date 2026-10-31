-- Claude weekly usage: optional, pushed automatically from each person's own Claude Code status line.
-- One row per person per weekly window (keyed by when the window resets). A window's percentage only rises, so
-- ingest keeps the highest value seen. Same ingest token as the sleep Shortcut; groupmates can read, nobody writes directly.

create table if not exists public.claude_usage_weeks (
  user_id uuid not null references public.profiles (id) on delete cascade,
  week_ends_at timestamptz not null,
  pct numeric(5, 2) not null check (pct between 0 and 100),
  updated_at timestamptz not null default now(),
  primary key (user_id, week_ends_at)
);

alter table public.claude_usage_weeks enable row level security;

drop policy if exists claude_usage_weeks_select on public.claude_usage_weeks;
create policy claude_usage_weeks_select on public.claude_usage_weeks
  for select to authenticated
  using (private.shares_group_with(user_id));

revoke all on public.claude_usage_weeks from public, anon, authenticated;
grant select on public.claude_usage_weeks to authenticated;

create or replace function public.ingest_claude_usage(
  p_token text,
  p_week_pct numeric,
  p_week_resets_at timestamptz
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_end timestamptz;
begin
  update public.ingest_tokens
  set last_used_at = now()
  where token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
    and revoked_at is null
  returning user_id into v_user_id;

  if v_user_id is null then
    raise exception 'Invalid token';
  end if;
  if p_week_pct is null or p_week_pct < 0 or p_week_pct > 100 then
    raise exception 'Percentage must be between 0 and 100';
  end if;
  -- The reset moment is at most a week ahead; the hour rounding absorbs second-level jitter between reports.
  if p_week_resets_at is null or p_week_resets_at < now() - interval '1 day' or p_week_resets_at > now() + interval '8 days' then
    raise exception 'Reset time out of range';
  end if;
  v_end := date_trunc('hour', p_week_resets_at + interval '30 minutes');

  insert into public.claude_usage_weeks (user_id, week_ends_at, pct)
  values (v_user_id, v_end, round(p_week_pct, 2))
  on conflict (user_id, week_ends_at) do update set
    pct = greatest(public.claude_usage_weeks.pct, excluded.pct),
    updated_at = now();
end;
$$;

revoke execute on function public.ingest_claude_usage(text, numeric, timestamptz) from public, anon, authenticated;
grant execute on function public.ingest_claude_usage(text, numeric, timestamptz) to anon, authenticated;
