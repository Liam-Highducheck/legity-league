# Claude weekly usage

Optional. Your Claude Code status line already receives how much of your weekly Claude limit you've used
(`rate_limits.seven_day.used_percentage`, Pro/Max/Ultra plans). A tiny script posts that number to the league
(`ingest_claude_usage`), and it shows on your profile as This week, Last week, 4-week average and Lifetime average.

Your Claude login never leaves your computer: only the percentage and the moment the week resets are sent, with
the same key as the sleep Shortcut. It runs locally, uses no tokens, and posts at most once every 5 minutes.

## Easiest: let Claude do it

In the native app: Me → Devices → **Claude usage** → *Create key for Claude Code* → **Copy setup prompt**, then paste it into Claude Code.
The prompt installs the script, writes your key, edits `~/.claude/settings.json` without losing other settings (if Claude Code's auto mode blocks a step, it hands you the command as a bash block to run yourself), and checks the key
without saving any data (it sends an out-of-range 101% that only a valid key gets as far as rejecting). The prompt contains your key,
so revoke it under Keys if it ends up somewhere it shouldn't. Source: `packages/core/src/claudeUsageSetup.ts`.

## Set up by hand (once)

1. Install `jq` (`brew install jq`).
2. Copy the script and make it executable:
   ```bash
   cp scripts/claude-usage-statusline.sh ~/.claude/legity-usage.sh && chmod +x ~/.claude/legity-usage.sh
   ```
3. Create `~/.claude/legity-usage.env`. In the native app, Me → Devices → **Claude usage** → *Create key for Claude Code* gives you
   the exact contents to copy. Otherwise use an ingest key and the project anon key (public, in `web/.env.production`):
   ```bash
   LEGITY_TOKEN=ll_...
   LEGITY_ANON_KEY=...
   ```
4. In `~/.claude/settings.json`:
   ```json
   { "statusLine": { "type": "command", "command": "~/.claude/legity-usage.sh" } }
   ```
   Already have a status line? Run your own script first and call this one with the same stdin.

## Limits

- Updates only while Claude Code is open and has made a request that session. Use on claude.ai or the Claude app
  may not be counted (Anthropic doesn't document it), and idle weeks leave no row at all.
- A week's value is the highest seen before it reset, so the last stretch of a week you didn't open Claude Code is missed.
- Percent of your own plan's limit, so Pro and Max users aren't directly comparable.
- Claude Code's `rate_limits` field isn't versioned in its docs; if your percentage never appears, update Claude Code.

Rules: `packages/core/src/claudeUsage.ts` (tested). Table `claude_usage_weeks`, RPC `ingest_claude_usage`.
