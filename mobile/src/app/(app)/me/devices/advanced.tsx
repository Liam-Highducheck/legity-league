import { useEffect, useState } from 'react'
import { Share, Text, View } from 'react-native'
import * as BackgroundTask from 'expo-background-task'
import * as Clipboard from 'expo-clipboard'
import { Check, ClipboardCopy, Share2 } from 'lucide-react-native'
import { useCreateToken, useRevokeToken, useTokens } from '@legity/data/queries'
import { buildClaudeUsagePrompt } from '@legity/core/claudeUsageSetup'
import { confirm } from '../../../../lib/confirm'
import { onSynced, onSyncing, syncLog, type SyncLogEntry } from '../../../../lib/syncState'
import { SUPABASE_ANON_KEY, SUPABASE_URL } from '../../../../lib/supabase'
import { Button, Card, ErrorText, ListItem, PageHead, Screen, Spinner, T } from '../../../../components/ui'
import { useColors } from '../../../../lib/theme'

export default function Advanced() {
  const c = useColors()
  const tokens = useTokens()
  const revoke = useRevokeToken()
  const createToken = useCreateToken()
  const [usageToken, setUsageToken] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  // the first press makes the key; later presses reuse it so the prompt stays the same
  const usagePrompt = async () => {
    const token = usageToken ?? (await createToken.mutateAsync('Claude Code'))
    setUsageToken(token)
    return buildClaudeUsagePrompt({ token, anonKey: SUPABASE_ANON_KEY, supabaseUrl: SUPABASE_URL })
  }
  const [log, setLog] = useState<SyncLogEntry[]>(syncLog)
  const [showLog, setShowLog] = useState(false)
  useEffect(() => {
    const refresh = () => setLog(syncLog())
    const offA = onSynced(refresh)
    const offB = onSyncing(refresh)
    refresh()
    return () => {
      offA()
      offB()
    }
  }, [])

  return (
    <Screen>
      <PageHead title="Advanced" back />

      <Card title="Claude usage" gap={12}>
        <T muted small>Show your weekly Claude usage on your profile.</T>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}>
            <Button
              title={copied ? 'Copied' : 'Copy prompt'}
              variant="secondary"
              icon={copied ? Check : ClipboardCopy}
              busy={createToken.isPending}
              onPress={async () => {
                await Clipboard.setStringAsync(await usagePrompt())
                setCopied(true)
                setTimeout(() => setCopied(false), 1800)
              }}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Button
              title="Share"
              variant="secondary"
              icon={Share2}
              disabled={createToken.isPending}
              onPress={async () => {
                await Share.share({ message: await usagePrompt() })
              }}
            />
          </View>
        </View>
        <ErrorText error={createToken.error} />
      </Card>

      <Card title="Keys">
        {tokens.isLoading ? (
          <Spinner />
        ) : (tokens.data ?? []).length === 0 ? (
          <T muted>No keys yet.</T>
        ) : (
          <View>
            {tokens.data!.map((t, i, arr) => (
              <ListItem key={t.id} chevron={false} last={i === arr.length - 1}>
                <View style={{ flex: 1 }}>
                  <T>
                    <T bold>{t.label}</T> <Text style={{ color: c.muted, fontFamily: 'Menlo', fontSize: 13 }}>{t.token_prefix}…</Text>
                  </T>
                  <T muted small>
                    {t.revoked_at ? 'Revoked' : t.last_used_at ? `Last used ${new Date(t.last_used_at).toLocaleString('en-AU')}` : 'Never used'}
                  </T>
                </View>
                {!t.revoked_at && (
                  <Button
                    small
                    variant="danger"
                    title="Revoke"
                    disabled={revoke.isPending}
                    onPress={async () => {
                      if (await confirm('Revoke this key?', 'Whatever is using it will stop syncing.', 'Revoke')) revoke.mutate(t.id)
                    }}
                  />
                )}
              </ListItem>
            ))}
          </View>
        )}
        <ErrorText error={revoke.error} />
      </Card>

      <Card title="Sync log" gap={10} right={<Text onPress={() => setShowLog((v) => !v)} style={{ color: c.accent, fontSize: 13 }}>{showLog ? 'Hide' : 'Show'}</Text>}>
        {showLog &&
          (log.length === 0 ? (
            <T muted small>Nothing yet.</T>
          ) : (
            log.slice(0, 25).map((e, i) => (
              <View key={`${e.at}-${i}`} style={{ flexDirection: 'row', gap: 8 }}>
                <Text style={{ color: c.muted, fontFamily: 'Menlo', fontSize: 11, width: 92 }}>
                  {new Date(e.at).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
                </Text>
                <Text style={{ flex: 1, fontSize: 12, color: e.outcome === 'ok' ? c.teal : e.outcome === 'error' ? c.danger : c.muted }}>
                  {e.reason} · {e.outcome}
                  {e.segments != null ? ` · ${e.segments} samples` : ''}
                  {e.detail ? ` · ${e.detail}` : ''}
                </Text>
              </View>
            ))
          ))}
      </Card>

      {__DEV__ && (
        <Button
          title="Run the background task now (dev only)"
          variant="secondary"
          onPress={async () => {
            await BackgroundTask.triggerTaskWorkerForTestingAsync()
          }}
        />
      )}

    </Screen>
  )
}
