-- Count sleep the way Apple's Sleep Score does, so our score gets the same inputs (docs/scoring.md):
--   * minutes asleep, wake-ups and awake minutes are worked out on whole minutes, and sub-45-second blips are skipped
--   * the zone a night was slept in survives a later sync that doesn't send one
--   * the awake segments are kept in raw.awake, so the rules can be re-checked later
-- Nothing stored is rewritten here: nights are recounted when they next sync. Only private.ingest_core changes.

create or replace function private.ingest_core(
  p_user_id uuid,
  p_token_id uuid,
  p_segments jsonb,
  p_source text,
  p_trigger text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tz text;
  v_result jsonb;
begin
  if jsonb_typeof(p_segments) is distinct from 'array' then
    raise exception 'p_segments must be a JSON array (got %: %)', jsonb_typeof(p_segments), left(p_segments::text, 300);
  end if;
  if jsonb_array_length(p_segments) > 5000 then
    raise exception 'Too many segments (max 5000)';
  end if;

  select timezone into v_tz from public.profiles where id = p_user_id;

  with segs as (
    select
      (seg ->> 'start')::timestamptz as s,
      (seg ->> 'end')::timestamptz as e,
      nullif(btrim(seg ->> 'tz'), '') as tz,
      case
        when lower(coalesce(seg ->> 'value', seg ->> 'stage', '')) like '%deep%' then 'deep'
        when lower(coalesce(seg ->> 'value', seg ->> 'stage', '')) like '%rem%' then 'rem'
        when lower(coalesce(seg ->> 'value', seg ->> 'stage', '')) like '%core%'
          or lower(coalesce(seg ->> 'value', seg ->> 'stage', '')) like '%light%' then 'core'
        when lower(coalesce(seg ->> 'value', seg ->> 'stage', '')) like '%awake%' then 'awake'
        when lower(coalesce(seg ->> 'value', seg ->> 'stage', '')) like '%in bed%'
          or lower(coalesce(seg ->> 'value', seg ->> 'stage', '')) like '%inbed%' then 'inbed'
        else 'asleep'
      end as stage
    from jsonb_array_elements(p_segments) as t(seg)
  ),
  valid as (
    select s, e, case when stage = 'inbed' then 'asleep' else stage end as stage
    from segs
    where s is not null and e > s
      and (
        stage in ('deep', 'rem', 'core', 'asleep')
        or (stage = 'inbed'
            and not exists (select 1 from segs x where x.stage in ('deep', 'rem', 'core', 'asleep')))
      )
  ),
  -- merge overlapping intervals (gaps-and-islands)
  ordered as (
    select s, e,
      max(e) over (order by s, e rows between unbounded preceding and 1 preceding) as prev_max
    from valid
  ),
  islands as (
    select s, e,
      sum(case when prev_max is null or s > prev_max then 1 else 0 end)
        over (order by s, e) as island
    from ordered
  ),
  merged as (
    select min(s) as s, max(e) as e from islands group by island
  ),
  -- group merged intervals into sessions
  flagged as (
    select s, e,
      case when lag(e) over (order by s) is null
             or s - lag(e) over (order by s) > interval '3 hours'
           then 1 else 0 end as new_session
    from merged
  ),
  numbered as (
    select s, e, sum(new_session) over (order by s) as sess from flagged
  ),
  sessions as (
    select sess, min(s) as sleep_start, max(e) as sleep_end
    from numbered group by sess
  ),
  -- the holes inside a session. A blip is a hole under 45 s with the same stage on both sides: Apple treats it as asleep
  holes as (
    select g.sess, g.gs, g.ge,
      g.ge - g.gs < interval '45 seconds' and exists (
        select 1 from valid p join valid n on n.stage = p.stage where p.e = g.gs and n.s = g.ge
      ) as blip
    from (select sess, lag(e) over (partition by sess order by s) as gs, s as ge from numbered) g
    where g.gs is not null
  ),
  -- minutes asleep the way Apple counts them: the night widened to whole minutes, minus every hole with its two ends
  -- rounded to the minute
  asleep_in as (
    select ss.sess,
      (ceil(extract(epoch from ss.sleep_end) / 60) - floor(extract(epoch from ss.sleep_start) / 60)
        - coalesce((select sum(round(extract(epoch from h.ge) / 60) - round(extract(epoch from h.gs) / 60))
                    from holes h where h.sess = ss.sess and not h.blip), 0))::int as asleep
    from sessions ss
  ),
  -- Apple's explicit Awake segments that fall inside a session (not before sleep onset or after waking), counted like
  -- Apple's "4 wake-ups, 9m total": start and end rounded to the minute, and spells that round to nothing don't count
  awake_segs as (
    select ss.sess, a.s, a.e,
      case when exists (select 1 from holes h where h.sess = ss.sess and h.blip and a.s >= h.gs and a.e <= h.ge) then 0
           else round(extract(epoch from a.e) / 60) - round(extract(epoch from a.s) / 60) end as mins
    from sessions ss
    join segs a on a.stage = 'awake' and a.s is not null and a.e > a.s
               and a.s >= ss.sleep_start and a.e <= ss.sleep_end
  ),
  awake_in as (
    select sess, count(*) filter (where mins > 0) as wakes, sum(mins) as awake_min,
      jsonb_agg(jsonb_build_object('start', s, 'end', e) order by s) as segs
    from awake_segs group by sess
  ),
  zones as materialized (select name from pg_timezone_names),
  -- the zone the session was slept in: the latest segment that names a valid zone (history import sends one)
  session_tz as (
    select ss.sess, (array_agg(z.name order by sg.e desc))[1] as tz
    from sessions ss
    join segs sg on sg.tz is not null and sg.s >= ss.sleep_start and sg.s < ss.sleep_end
    join zones z on z.name = sg.tz
    group by ss.sess
  ),
  detail as (
    select
      ss.sleep_start, ss.sleep_end, ai.asleep, coalesce(max(st.tz), v_tz) as tz, max(st.tz) as sent_tz,
      -- sleep-stage data (core/deep/REM) means a tracker like an Apple Watch; asleep/in-bed only means phone-only data
      bool_or(v.stage in ('deep', 'rem', 'core')) as has_stages,
      coalesce(max(aw.wakes), 0) as wakes, coalesce(max(aw.awake_min), 0) as awake_min,
      coalesce(sum(v.e - v.s) filter (where v.stage = 'deep'), interval '0') as deep,
      coalesce(sum(v.e - v.s) filter (where v.stage = 'rem'), interval '0') as rem,
      jsonb_agg(jsonb_build_object('start', v.s, 'end', v.e, 'stage', v.stage) order by v.s) as segs,
      (array_agg(aw.segs))[1] as awake_segs
    from sessions ss
    join asleep_in ai on ai.sess = ss.sess
    join valid v on v.s >= ss.sleep_start and v.s < ss.sleep_end
    left join awake_in aw on aw.sess = ss.sess
    left join session_tz st on st.sess = ss.sess
    where ai.asleep >= 120
    group by ss.sess, ss.sleep_start, ss.sleep_end, ai.asleep
  ),
  nights as (
    select
      (sleep_end at time zone tz)::date as night_date,
      tz, sent_tz, sleep_start, sleep_end, asleep, wakes, awake_min as awake_mins, deep, rem, has_stages, segs, awake_segs,
      row_number() over (
        partition by (sleep_end at time zone tz)::date order by asleep desc
      ) as rn
    from detail
  ),
  ins as (
    insert into public.sleep_nights (
      user_id, night_date, source, sleep_start, sleep_end,
      duration_min, restorative_min, deep_min, rem_min, awake_min, wake_count, timezone, raw, device_class
    )
    select
      p_user_id, night_date, p_source, sleep_start, sleep_end,
      least(asleep, 1440),
      case when deep + rem > interval '0'
           then least(round(extract(epoch from deep + rem) / 60)::int,
                      asleep) end,
      case when deep > interval '0' then round(extract(epoch from deep) / 60)::int end,
      case when rem > interval '0' then round(extract(epoch from rem) / 60)::int end,
      awake_mins,
      wakes,
      tz,
      jsonb_strip_nulls(jsonb_build_object('segments', segs, 'awake', awake_segs, 'tz', sent_tz)),
      case when has_stages then 'watch' else 'phone' end
    from nights
    where rn = 1
    on conflict (user_id, night_date) do update set
      source = excluded.source,
      sleep_start = excluded.sleep_start,
      sleep_end = excluded.sleep_end,
      duration_min = excluded.duration_min,
      restorative_min = excluded.restorative_min,
      deep_min = excluded.deep_min,
      rem_min = excluded.rem_min,
      awake_min = excluded.awake_min,
      wake_count = excluded.wake_count,
      -- a sync that doesn't say where you slept must not replace a zone an earlier one did send
      timezone = case
        when excluded.raw ->> 'tz' is null and public.sleep_nights.raw ->> 'tz' is not null then public.sleep_nights.timezone
        else excluded.timezone end,
      raw = case
        when excluded.raw ->> 'tz' is null and public.sleep_nights.raw ->> 'tz' is not null
          then excluded.raw || jsonb_build_object('tz', public.sleep_nights.raw ->> 'tz')
        else excluded.raw end,
      device_class = excluded.device_class
    where public.sleep_nights.source <> excluded.source
       or excluded.duration_min >= public.sleep_nights.duration_min
       -- the same night (or more of it) recounted; only a sync that cuts the night short is ignored
       or (excluded.sleep_start <= public.sleep_nights.sleep_start and excluded.sleep_end >= public.sleep_nights.sleep_end)
    returning night_date, duration_min
  )
  select jsonb_build_object(
    'nights',
    coalesce(jsonb_agg(jsonb_build_object('night_date', night_date, 'duration_min', duration_min)
                       order by night_date), '[]'::jsonb)
  )
  into v_result
  from ins;

  insert into public.ingest_events (user_id, token_id, trigger_label, segment_count, nights_written)
  values (
    p_user_id,
    p_token_id,
    left(nullif(btrim(p_trigger), ''), 40),
    jsonb_array_length(p_segments),
    jsonb_array_length(v_result -> 'nights')
  );

  return v_result;
end;
$$;

revoke execute on function private.ingest_core(uuid, uuid, jsonb, text, text) from public, anon, authenticated;
