import { useState } from 'react'
import { Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useQueryClient } from '@tanstack/react-query'
import { Check, FileUp, HeartPulse, RefreshCw } from 'lucide-react-native'
import { manualSync } from '../../../../lib/healthSync'
import { HEALTH_NAME } from '../../../../lib/health'
import { setBackgroundSync } from '../../../../background'
import { backgroundEnabled } from '../../../../lib/syncState'
import { SyncCoverage } from '../../../../components/SyncCoverage'
import { Button, Card, ErrorText, ListItem, PageHead, Row, Screen, T, Toggle } from '../../../../components/ui'
import { useColors } from '../../../../lib/theme'

export default function Devices() {
  const router = useRouter()
  const c = useColors()
  const qc = useQueryClient()
  const [busy, setBusy] = useState<'sync' | 'backfill' | null>(null)
  const [progress, setProgress] = useState<string | null>(null)
  const [bg, setBg] = useState(backgroundEnabled)
  const [bgError, setBgError] = useState<unknown>(null)
  const [result, setResult] = useState<string | null>(null)
  const [error, setError] = useState<unknown>(null)

  async function run(kind: 'sync' | 'backfill') {
    setBusy(kind)
    setError(null)
    setResult(null)
    try {
      const { segments } = await manualSync(kind === 'sync' ? 7 : 'all', kind === 'sync' ? 'devices-sync' : 'backfill', (done, total) =>
        setProgress(total > 1 ? `Sent ${done} of ${total} batches…` : null),
      )
      setResult(segments === 0 ? `No sleep found in ${HEALTH_NAME}.` : 'Synced')
      await qc.invalidateQueries({ queryKey: ['my-nights'] })
      await qc.invalidateQueries({ queryKey: ['group-nights'] })
      await qc.invalidateQueries({ queryKey: ['tokens'] })
    } catch (e) {
      setError(e)
    } finally {
      setBusy(null)
      setProgress(null)
    }
  }

  return (
    <Screen>
      <PageHead title="Devices" back />

      <Card title={HEALTH_NAME} gap={14}>
        <Row gap={8}>
          <HeartPulse size={20} color={c.accent} />
          <T bold style={{ flex: 1 }}>Connected</T>
        </Row>
        <Button title="Sync now" icon={RefreshCw} busy={busy === 'sync'} disabled={busy != null} onPress={() => run('sync')} />
        {busy !== 'backfill' && result && (
          <Row gap={6}>
            <Check size={16} color={c.teal} />
            <T small color={c.teal}>{result}</T>
          </Row>
        )}
        <ErrorText error={error} />
        <Row between>
          <T bold>Sync in the background</T>
          <Toggle
            on={bg}
            label="Sync in the background"
            onChange={async (v) => {
              setBg(v)
              setBgError(null)
              try {
                await setBackgroundSync(v)
              } catch (e) {
                setBgError(e)
                setBg(!v)
              }
            }}
          />
        </Row>
        <ErrorText error={bgError} />
      </Card>

      <SyncCoverage importing={busy === 'backfill'} disabled={busy != null} progress={progress} onImport={() => run('backfill')} />

      <Button title="Import from Sleep Cycle" variant="secondary" icon={FileUp} onPress={() => router.push('/me/devices/sleep-cycle')} />

      <Card flush>
        <ListItem last onPress={() => router.push('/me/devices/advanced')}>
          <T bold style={{ flex: 1 }}>Advanced</T>
        </ListItem>
      </Card>
    </Screen>
  )
}
