import { useState } from 'react'
import { Pressable, Text, View, useWindowDimensions } from 'react-native'
import { useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Check, ChevronLeft, HeartPulse } from 'lucide-react-native'
import { useQueryClient } from '@tanstack/react-query'
import { hhmm } from '@legity/core/format'
import { useAuth } from '@legity/data/auth'
import { useProfile, useUpdateProfile } from '@legity/data/queries'
import { manualSync } from '../lib/healthSync'
import { confirm } from '../lib/confirm'
import { supabase } from '../lib/supabase'
import { HEALTH_NAME } from '../lib/health'
import { PROFILE_SOURCE } from '../lib/healthSource'
import { SleepDial } from '../components/SleepDial'
import { Button, ErrorText, Field, Screen, Spinner, T } from '../components/ui'
import { useColors } from '../lib/theme'

/** One narrow column for the connect and success screens, so the icon, text and button share a width. */
const COLUMN = { width: '100%', maxWidth: 320, alignItems: 'center', gap: 18 } as const

type Step = 'you' | 'sleep' | 'connect'
const STEPS: Step[] = ['you', 'sleep', 'connect']

// Remember the step across reloads (e.g. an update restarting the app mid-onboarding).
const STEP_KEY = 'll_onb_step'
function readStep(): number {
  try {
    return Math.max(0, Number(localStorage.getItem(STEP_KEY)) || 0)
  } catch {
    return 0
  }
}
function saveStep(n: number) {
  try {
    localStorage.setItem(STEP_KEY, String(n))
  } catch {
    /* ignore */
  }
}

export default function Onboarding() {
  const router = useRouter()
  const c = useColors()
  const qc = useQueryClient()
  const insets = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  const profile = useProfile()
  const { session } = useAuth()
  const update = useUpdateProfile()
  const [i, setI] = useState(readStep)
  const [fullName, setFullName] = useState<string | null>(null)
  const [displayName, setDisplayName] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const [bed, setBed] = useState<number | null>(null)
  const [wake, setWake] = useState<number | null>(null)
  const [syncing, setSyncing] = useState(false)
  const [connected, setConnected] = useState(false)
  const [syncMsg, setSyncMsg] = useState<string | null>(null)
  const [syncError, setSyncError] = useState<unknown>(null)

  if (!profile.data) return <Screen><Spinner /></Screen>
  const p = profile.data
  const toMin = (t: string) => {
    const [h, m] = hhmm(t).split(':').map(Number)
    return (h || 0) * 60 + (m || 0)
  }
  const toHHMM = (n: number) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`
  const bedMin = bed ?? toMin(p.target_bedtime)
  const wakeMin = wake ?? toMin(p.target_wake)
  // the signup trigger fills a missing display name from the email, which makes a poor suggestion
  const emailName = (session?.user.email ?? '').split('@')[0]
  const suggestedName = p.display_name === emailName ? '' : p.display_name
  const step = STEPS[Math.min(i, STEPS.length - 1)]
  const go = (n: number) => {
    const clamped = Math.min(Math.max(n, 0), STEPS.length - 1)
    saveStep(clamped)
    setI(clamped)
  }
  const next = () => go(i + 1)

  async function finish() {
    await update.mutateAsync({ onboarded_at: new Date().toISOString(), sleep_source: PROFILE_SOURCE })
    saveStep(0)
    await qc.invalidateQueries({ queryKey: ['profile'] })
    router.replace('/')
  }

  async function connect() {
    setSyncing(true)
    setSyncError(null)
    setSyncMsg(null)
    try {
      await manualSync(14, 'onboarding')
      setConnected(true)
      // report nights, not raw sleep records (one night is many records)
      const { count } = await supabase
        .from('sleep_nights')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', session?.user.id ?? '')
      const nights = count ?? 0
      setSyncMsg(nights === 0 ? `Connected, but ${HEALTH_NAME} has no recent sleep yet.` : `Synced ${nights} ${nights === 1 ? 'night' : 'nights'}.`)
    } catch (e) {
      setSyncError(e)
    } finally {
      setSyncing(false)
    }
  }

  return (
    <Screen scrollEnabled={!dragging}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
        <Pressable onPress={() => go(i - 1)} hitSlop={10} style={{ width: 70, flexDirection: 'row', alignItems: 'center', opacity: i === 0 ? 0 : 1 }} disabled={i === 0} accessibilityLabel="Previous step">
          <ChevronLeft size={22} color={c.accent} style={{ marginLeft: -4 }} />
          <Text style={{ color: c.accent, fontSize: 16 }}>Back</Text>
        </Pressable>
        <View style={{ flexDirection: 'row', gap: 6 }}>
          {STEPS.map((s, idx) => (
            <View key={s} style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: idx <= i ? c.accent : c.line }} />
          ))}
        </View>
        <View style={{ width: 70 }} />
      </View>

      {step === 'you' && (
        <>
          <Text style={{ color: c.text, fontSize: 28, fontWeight: '700', letterSpacing: -0.56 }}>Who are you?</Text>
          <Field label="Your name" value={fullName ?? p.full_name ?? ''} onChangeText={setFullName} maxLength={80} autoComplete="name" />
          <Field label="Display name (shown everywhere in the league)" value={displayName ?? suggestedName} onChangeText={setDisplayName} maxLength={40} />
          <ErrorText error={update.error} />
          <Button
            title="Next"
            busy={update.isPending}
            disabled={!(displayName ?? suggestedName).trim() || !(fullName ?? p.full_name ?? '').trim()}
            onPress={async () => {
              await update.mutateAsync({
                display_name: (displayName ?? suggestedName).trim(),
                full_name: (fullName ?? p.full_name ?? '').trim() || null,
                timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || p.timezone,
              })
              next()
            }}
          />
        </>
      )}

      {step === 'sleep' && (
        <>
          <Text style={{ color: c.text, fontSize: 28, fontWeight: '700', letterSpacing: -0.56 }}>Your sleep schedule</Text>
          <T muted>Drag either end to set when you go to bed and wake up, or drag the middle to move the whole block.</T>
          <SleepDial bed={bedMin} wake={wakeMin} onChange={(b, w) => { setBed(b); setWake(w) }} onDragging={setDragging} />
          <ErrorText error={update.error} />
          <Button
            title="Next"
            busy={update.isPending}
            onPress={async () => {
              await update.mutateAsync({
                target_bedtime: toHHMM(bedMin),
                target_wake: toHHMM(wakeMin),
                blackout_enabled: false,
              })
              next()
            }}
          />
        </>
      )}

      {step === 'connect' && !connected && (
        // fills the screen so "Skip for now" sits at the very bottom; centring in the space under the header already
        // lands a little below the screen's centre, which is where it looks centred
        <View style={{ minHeight: height - insets.top - insets.bottom - 80 }}>
          <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
            <View style={COLUMN}>
            <View style={{ width: 84, height: 84, borderRadius: 42, backgroundColor: c.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
              <HeartPulse size={40} color={c.accent} strokeWidth={1.8} />
            </View>
            <Text style={{ color: c.text, fontSize: 28, fontWeight: '700', letterSpacing: -0.56, textAlign: 'center' }}>Connect your sleep</Text>
            <T muted style={{ textAlign: 'center' }}>
              Legity League reads your sleep from {HEALTH_NAME} to score your nights. Only sleep is read, and nothing is ever written back.
            </T>
            <View style={{ alignSelf: 'stretch', gap: 10 }}>
              <Button title={syncing ? 'Connecting…' : `Connect ${HEALTH_NAME}`} busy={syncing} onPress={connect} />
              <ErrorText error={syncError} />
            </View>
            </View>
          </View>
          <Pressable
            onPress={async () => {
              const ok = await confirm(
                'Skip for now?',
                `Without ${HEALTH_NAME}, none of your nights can be scored or ranked. You can connect any time in Me → Devices & auto-sync.`,
                'Skip',
                false,
              )
              if (ok) await finish()
            }}
            disabled={update.isPending || syncing}
            hitSlop={12}
            style={{ alignItems: 'center', paddingVertical: 12 }}
            accessibilityRole="button"
          >
            <Text style={{ color: c.muted, fontSize: 15 }}>Skip for now</Text>
          </Pressable>
        </View>
      )}
      {step === 'connect' && connected && (
        <View style={{ minHeight: height - insets.top - insets.bottom - 80, justifyContent: 'center', alignItems: 'center' }}>
          <View style={COLUMN}>
          <View style={{ width: 84, height: 84, borderRadius: 42, backgroundColor: c.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
            <Check size={44} color={c.teal} strokeWidth={2.4} />
          </View>
          <Text style={{ color: c.text, fontSize: 28, fontWeight: '700', letterSpacing: -0.56, textAlign: 'center' }}>You&apos;re all set</Text>
          <T muted style={{ textAlign: 'center' }}>{syncMsg ?? `${HEALTH_NAME} is connected.`}</T>
          <View style={{ alignSelf: 'stretch', gap: 10 }}>
            <ErrorText error={update.error} />
            <Button title={update.isPending ? 'Starting…' : 'Get started'} busy={update.isPending} onPress={finish} />
          </View>
          </View>
        </View>
      )}
    </Screen>
  )
}
