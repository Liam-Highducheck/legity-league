import { addDays, todayISO } from '@legity/core/dates'
import { COVERAGE_DAYS, buildCoverage } from '@legity/core/coverage'
import { useMyNights, useProfile } from '@legity/data/queries'
import { DatabaseBackup } from 'lucide-react-native'
import { CoverageGrid } from './CoverageGrid'
import { Button, Card, T } from './ui'

/** Which of the last 30 nights have data, plus one button that pulls the whole history in from Health. */
export function SyncCoverage({
  onImport,
  importing,
  disabled,
  progress,
}: {
  onImport: () => void
  importing: boolean
  disabled?: boolean
  progress?: string | null
}) {
  const profile = useProfile()
  const today = todayISO(profile.data?.timezone)
  const nights = useMyNights(addDays(today, -(COVERAGE_DAYS - 1)), today)

  if (!profile.data || nights.isLoading) return null

  const cells = buildCoverage((nights.data ?? []).map((n) => n.night_date), today)
  const synced = cells.filter((c) => c.state === 'synced').length

  return (
    <Card title="Sleep history" gap={12}>
      <T>
        <T bold>{synced}</T> of the last {COVERAGE_DAYS} nights
      </T>
      <CoverageGrid cells={cells} label={`${synced} of ${COVERAGE_DAYS} nights synced`} />
      <Button title="Import all sleep history" variant="secondary" icon={DatabaseBackup} busy={importing} disabled={disabled} onPress={onImport} />
      {progress ? <T muted small>{progress}</T> : null}
    </Card>
  )
}
