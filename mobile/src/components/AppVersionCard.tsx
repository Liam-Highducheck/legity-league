import { useState } from 'react'
import { View } from 'react-native'
import Constants from 'expo-constants'
import * as Updates from 'expo-updates'
import { Button, Card, Row, T } from './ui'

// Dev builds load their JavaScript from Metro, where the update calls always throw.
const CAN_UPDATE = Updates.isEnabled && !__DEV__

/** The installed version, with a manual check for an over-the-air update: one tap checks and downloads, a second restarts into it. */
export function AppVersionCard() {
  // also true when the automatic check at launch already downloaded one in the background
  const { isUpdatePending } = Updates.useUpdates()
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<'current' | 'failed' | null>(null)

  const run = async (action: () => Promise<'current' | null>) => {
    setBusy(true)
    setResult(null)
    try {
      setResult(await action())
    } catch {
      setResult('failed')
    } finally {
      setBusy(false)
    }
  }

  const check = () =>
    run(async () => {
      const found = await Updates.checkForUpdateAsync()
      if (!found.isAvailable && !found.isRollBackToEmbedded) return 'current'
      const fetched = await Updates.fetchUpdateAsync()
      return fetched.isNew || fetched.isRollBackToEmbedded ? null : 'current'
    })

  const restart = () =>
    run(async () => {
      await Updates.reloadAsync()
      return null
    })

  const status =
    result === 'failed' ? "Couldn't update. Try again." : isUpdatePending ? 'Update ready' : result === 'current' ? 'Up to date' : null

  return (
    <Card>
      <Row between>
        <View style={{ flex: 1 }}>
          <T bold>Version {Constants.expoConfig?.version ?? '0.1'}</T>
          {/* always takes its line, so the card doesn't grow when a result appears */}
          {CAN_UPDATE && <T muted small>{status ?? ' '}</T>}
        </View>
        {CAN_UPDATE && (
          <Button
            small
            variant={isUpdatePending ? 'primary' : 'secondary'}
            title={isUpdatePending ? 'Restart to update' : 'Check for updates'}
            busy={busy}
            onPress={isUpdatePending ? restart : check}
            style={{ minWidth: 164 }}
          />
        )}
      </Row>
    </Card>
  )
}
