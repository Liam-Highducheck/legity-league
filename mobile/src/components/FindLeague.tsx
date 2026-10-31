import { useState } from 'react'
import { Text, View } from 'react-native'
import { Trophy } from 'lucide-react-native'
import { useCreateGroup, useJoinGroup } from '@legity/data/queries'
import { useGroup } from '@legity/data/group'
import { Button, Card, ErrorText, Field, T } from './ui'
import { useColors } from '../lib/theme'

/** Shown wherever a league is needed and the user isn't in one yet (League tab, empty states). */
export function FindLeague() {
  const c = useColors()
  const create = useCreateGroup()
  const join = useJoinGroup()
  const { setGroupId } = useGroup()
  const [name, setName] = useState('')
  const [code, setCode] = useState('')

  return (
    <>
      <View style={{ alignItems: 'center', gap: 6, marginTop: 24 }}>
        <Trophy size={44} color={c.gold} strokeWidth={1.6} />
        <Text style={{ color: c.text, fontSize: 28, fontWeight: '700', letterSpacing: -0.5 }}>Find your league</Text>
        <T muted style={{ textAlign: 'center' }}>
          A league is where you and your friends compete on sleep. Join one with an invite code, or start your own and invite people.
        </T>
      </View>

      <Card title="Join with a code" gap={14}>
        <Field value={code} onChangeText={(t) => setCode(t.toUpperCase())} placeholder="Invite code" autoCapitalize="characters" autoCorrect={false} />
        <ErrorText error={join.error} />
        <Button
          title="Join"
          busy={join.isPending}
          disabled={code.trim().length < 6}
          onPress={async () => setGroupId(await join.mutateAsync(code.trim()))}
        />
      </Card>

      <Card title="Start a league" gap={14}>
        <Field value={name} onChangeText={setName} placeholder="League name" maxLength={60} />
        <ErrorText error={create.error} />
        <Button title="Create league" busy={create.isPending} disabled={!name.trim()} onPress={async () => setGroupId(await create.mutateAsync(name))} />
      </Card>

      <T muted small style={{ textAlign: 'center' }}>
        Your own sleep, trends and garden work without a league.
      </T>
    </>
  )
}
