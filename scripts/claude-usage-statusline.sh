#!/usr/bin/env bash
# Legity League: report your weekly Claude usage. Used as a Claude Code status line (see docs/claude-usage.md).
# Needs jq and curl. Reads LEGITY_TOKEN and LEGITY_ANON_KEY from ~/.claude/legity-usage.env.
input=$(cat)
. "$HOME/.claude/legity-usage.env" 2>/dev/null || exit 0
pct=$(jq -r '.rate_limits.seven_day.used_percentage // empty' <<<"$input")
ends=$(jq -r '.rate_limits.seven_day.resets_at // empty' <<<"$input")
if [ -n "$pct" ] && [ -n "$ends" ]; then
  stamp="$HOME/.claude/.legity-usage-last"
  now=$(date +%s)
  last=$(cat "$stamp" 2>/dev/null || echo 0)
  if [ $((now - last)) -ge 300 ]; then
    echo "$now" > "$stamp"
    ends_iso=$(date -u -r "$ends" +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -d "@$ends" +%Y-%m-%dT%H:%M:%SZ)
    curl -s -m 10 -o /dev/null -X POST "https://hupmixkoosuyljzpjpjg.supabase.co/rest/v1/rpc/ingest_claude_usage" \
      -H "apikey: $LEGITY_ANON_KEY" -H "Content-Type: application/json" \
      -d "{\"p_token\":\"$LEGITY_TOKEN\",\"p_week_pct\":$pct,\"p_week_resets_at\":\"$ends_iso\"}" >/dev/null 2>&1 &
  fi
fi
[ -n "$pct" ] && printf 'Week %.0f%%' "$pct"
