import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FlatList, Text, View, useWindowDimensions } from 'react-native'
import { useNavigation } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ChevronLeft, ChevronRight } from 'lucide-react-native'
import { addDays, daysBetween, formatDay, todayISO } from '@legity/core/dates'
import type { BlackoutState } from '@legity/core/blackout'
import { useGroup } from '@legity/data/group'
import { useBlackout } from '@legity/data/useBlackout'
import { useFirstNight, useProfile, useRoster } from '@legity/data/queries'
import { useUserId } from '@legity/data/auth'
import { DayPage } from '../../../components/DayPage'
import { Button, IconButton, Screen, Spinner } from '../../../components/ui'
import { useColors } from '../../../lib/theme'

export default function Today() {
  const profile = useProfile()
  // Re-renders every 30s, which also rolls the page over at midnight.
  const blackout = useBlackout()
  if (!profile.data) {
    return (
      <Screen tabs>
        <Spinner />
      </Screen>
    )
  }
  const today = todayISO(profile.data.timezone)
  return <DayPager key={today} today={today} blackout={blackout} />
}

/** Days side by side, today on the right and older days to its left, as in Apple Health. */
function DayPager({ today, blackout }: { today: string; blackout: BlackoutState }) {
  const c = useColors()
  const insets = useSafeAreaInsets()
  const { width } = useWindowDimensions()
  const navigation = useNavigation()
  const uid = useUserId()
  const { group } = useGroup()
  const roster = useRoster(group?.id)
  const first = useFirstNight([...new Set([uid, ...(roster.data ?? []).map((m) => m.user_id)])])

  const list = useRef<FlatList<string>>(null)
  const [height, setHeight] = useState(0)
  /** How many days back the page in view is. */
  const [back, setBack] = useState(0)

  // Never fewer days than the one in view, so switching groups while browsing can't pull the page away.
  const count = Math.max(first.data ? daysBetween(first.data, today) + 1 : 1, back + 1)
  const days = useMemo(() => Array.from({ length: count }, (_, i) => addDays(today, -i)), [count, today])

  const go = useCallback(
    (to: number) => list.current?.scrollToIndex({ index: to, animated: Math.abs(to - back) <= 7 }),
    [back],
  )

  // Tapping the tab you're already on goes back to today.
  useEffect(
    () =>
      navigation.addListener('tabPress' as never, () => {
        if (navigation.isFocused()) go(0)
      }),
    [navigation, go],
  )

  const renderItem = useCallback(
    ({ item }: { item: string }) => (
      <View style={{ width, height }}>
        <DayPage date={item} today={today} blackout={blackout} />
      </View>
    ),
    [width, height, today, blackout],
  )

  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 8 }}>
        <Text accessibilityRole="header" style={{ flex: 1, color: c.text, fontSize: 20, fontWeight: '700' }}>
          {back === 0 ? 'Today' : back === 1 ? 'Yesterday' : formatDay(days[back])}
        </Text>
        {back > 0 && <Button title="Today" small variant="secondary" onPress={() => go(0)} />}
        <IconButton icon={ChevronLeft} label="Previous day" disabled={back >= count - 1} onPress={() => go(back + 1)} />
        <IconButton icon={ChevronRight} label="Next day" disabled={back === 0} onPress={() => go(back - 1)} />
      </View>
      <View style={{ flex: 1 }} onLayout={(e) => setHeight(e.nativeEvent.layout.height)}>
        {height > 0 && (
          <FlatList
            key={width}
            ref={list}
            data={days}
            keyExtractor={(d) => d}
            renderItem={renderItem}
            horizontal
            inverted
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            initialScrollIndex={back}
            getItemLayout={(_, index) => ({ length: width, offset: width * index, index })}
            initialNumToRender={1}
            maxToRenderPerBatch={2}
            windowSize={3}
            scrollEventThrottle={16}
            onScroll={(e) => {
              const i = Math.round(e.nativeEvent.contentOffset.x / width)
              setBack(Math.max(0, Math.min(days.length - 1, i)))
            }}
          />
        )}
      </View>
    </View>
  )
}
