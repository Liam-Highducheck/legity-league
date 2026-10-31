import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { buildClaudeUsagePrompt, CLAUDE_USAGE_SCRIPT } from './claudeUsageSetup.ts'

describe('claude usage setup prompt', () => {
  it('embeds the same script as scripts/claude-usage-statusline.sh', () => {
    const file = readFileSync(new URL('../../../scripts/claude-usage-statusline.sh', import.meta.url), 'utf8')
    expect(CLAUDE_USAGE_SCRIPT).toBe(file)
  })

  it('contains the key, anon key and a data-free check', () => {
    const p = buildClaudeUsagePrompt({ token: 'll_abc', anonKey: 'ANON', supabaseUrl: 'https://x.supabase.co' })
    expect(p).toContain('LEGITY_TOKEN=ll_abc')
    expect(p).toContain('LEGITY_ANON_KEY=ANON')
    expect(p).toContain('https://x.supabase.co/rest/v1/rpc/ingest_claude_usage')
    expect(p).toContain('"p_week_pct":101')
    expect(p).toContain('#!/usr/bin/env bash')
    expect(p).toContain('.statusLine = ')
    expect(p).toContain('one fenced bash block per step you could not run')
  })
})
