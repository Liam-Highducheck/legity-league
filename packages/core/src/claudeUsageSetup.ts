/** The one-paste setup prompt for the Claude usage status line (docs/claude-usage.md). */

/** Same text as scripts/claude-usage-statusline.sh (a test fails if they drift). */
export const CLAUDE_USAGE_SCRIPT = String.raw`#!/usr/bin/env bash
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
`

export interface ClaudeUsageSetup {
  token: string
  anonKey: string
  supabaseUrl: string
}

/** Prompt a person pastes into their own Claude Code; it installs everything and checks the key without writing any data. */
export function buildClaudeUsagePrompt({ token, anonKey, supabaseUrl }: ClaudeUsageSetup): string {
  const fence = '`'.repeat(3)
  return [
    'Set up the Legity League weekly Claude usage status line on this computer. It sends only my weekly usage percentage and when the week resets to my league, nothing else. Do the steps in order and keep your replies short. Editing Claude Code\'s own settings (step 4) is often blocked in auto mode, and so can any other step be. If a step is blocked or denied, do not look for a way around it: carry on with the rest, then end with one fenced bash block per step you could not run, containing the exact command with real values filled in (not placeholders), so I can run it myself in a terminal. Say which step each block is for.',
    '',
    '1. Make sure jq and curl are installed. If jq is missing, tell me the install command (macOS: brew install jq) and ask before running it.',
    '',
    '2. Write exactly this to ~/.claude/legity-usage.sh and make it executable:',
    fence + 'bash',
    CLAUDE_USAGE_SCRIPT.trimEnd(),
    fence,
    '',
    '3. Write this to ~/.claude/legity-usage.env and set its permissions to 600. Never print the values back to me:',
    fence,
    `LEGITY_TOKEN=${token}`,
    `LEGITY_ANON_KEY=${anonKey}`,
    fence,
    '',
    '4. Add the status line to ~/.claude/settings.json, keeping every other setting. If a statusLine is already set, do not replace it: show me what it is and ask how I want to combine them. If none is set, this command does it:',
    fence + 'bash',
    `f=~/.claude/settings.json; [ -f "$f" ] || echo '{}' > "$f"; jq '.statusLine = {"type":"command","command":"~/.claude/legity-usage.sh"}' "$f" > "$f.tmp" && mv "$f.tmp" "$f"`,
    fence,
    '',
    '5. Check the key without saving any data. Run this and read the reply:',
    fence + 'bash',
    `curl -s -X POST "${supabaseUrl}/rest/v1/rpc/ingest_claude_usage" -H "apikey: ${anonKey}" -H "Content-Type: application/json" -d '{"p_token":"${token}","p_week_pct":101,"p_week_resets_at":"2026-01-01T00:00:00Z"}'`,
    fence,
    'A reply mentioning "Percentage must be between 0 and 100" means the key works. "Invalid token" means the key is wrong or revoked: stop and tell me. Do not send any other request.',
    '',
    '6. Tell me to restart Claude Code. My usage shows on my league profile after Claude Code makes its first request (Pro or Max plan needed).',
    '',
  ].join('\n')
}
