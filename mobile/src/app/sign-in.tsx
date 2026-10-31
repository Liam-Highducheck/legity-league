import { useState } from 'react'
import { Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { Moon } from 'lucide-react-native'
import { supabase } from '../lib/supabase'
import { Button, Card, ErrorText, Field, Muted, Screen, Segmented, Stack, T } from '../components/ui'
import { useColors } from '../lib/theme'

export default function SignIn() {
  const router = useRouter()
  const c = useColors()
  const [mode, setMode] = useState<'signin' | 'signup'>('signin')
  const [fullName, setFullName] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [checkEmail, setCheckEmail] = useState(false)

  const signUp = mode === 'signup'
  const ready = email.trim() && password.length >= (signUp ? 8 : 1) && (!signUp || (fullName.trim() && displayName.trim()))

  async function submit() {
    setBusy(true)
    setError(null)
    if (signUp) {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: { data: { display_name: displayName.trim(), full_name: fullName.trim() } },
      })
      setBusy(false)
      if (error) return setError(error)
      // With email confirmation on there's no session yet; otherwise the session listener takes over.
      if (!data.session) setCheckEmail(true)
      return
    }
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    setBusy(false)
    if (error) setError(error)
    // On success the session listener flips the route guards and the app takes over.
  }

  return (
    <Screen padTop={false}>
      <View style={{ height: 56 }} />
      <View style={{ alignItems: 'center', gap: 6, marginBottom: 12 }}>
        <Moon size={52} color={c.gold} strokeWidth={1.6} />
        <Text style={{ color: c.text, fontSize: 32, fontWeight: '700', letterSpacing: -0.64 }}>Legity League</Text>
        <T muted>Sleep like you mean it.</T>
      </View>
      {checkEmail ? (
        <Card>
          <T bold>Check your email.</T>
          <Muted>Confirm your address, then come back and sign in.</Muted>
          <Button
            title="Back to sign in"
            variant="secondary"
            onPress={() => {
              setCheckEmail(false)
              setMode('signin')
            }}
          />
        </Card>
      ) : (
        <Stack>
          <Segmented
            value={mode}
            onChange={(m) => {
              setMode(m)
              setError(null)
            }}
            options={[
              { value: 'signin', label: 'Sign in' },
              { value: 'signup', label: 'Create account' },
            ]}
          />
          {signUp && (
            <>
              <Field label="Your name" value={fullName} onChangeText={setFullName} autoComplete="name" maxLength={80} />
              <Field
                label="Display name (what everyone sees)"
                value={displayName}
                onChangeText={setDisplayName}
                maxLength={40}
              />
            </>
          )}
          <Field
            label="Email"
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
            autoCorrect={false}
            textContentType="emailAddress"
          />
          <Field
            label={signUp ? 'Password (8+ characters)' : 'Password'}
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoCapitalize="none"
            autoComplete={signUp ? 'new-password' : 'current-password'}
            textContentType={signUp ? 'newPassword' : 'password'}
            onSubmitEditing={ready ? submit : undefined}
          />
          <ErrorText error={error} />
          <Button
            title={signUp ? (busy ? 'Creating account…' : 'Create account') : busy ? 'Signing in…' : 'Sign in'}
            onPress={submit}
            busy={busy}
            disabled={!ready}
          />
        </Stack>
      )}
      <View style={{ alignItems: 'center' }}>
        <T muted>
          Got an invite?{' '}
          <Text style={{ color: c.accent }} onPress={() => router.push('/join')}>
            Join with a code
          </Text>
        </T>
      </View>
    </Screen>
  )
}
