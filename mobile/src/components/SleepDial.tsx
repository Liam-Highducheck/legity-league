import { useMemo, useRef, useState } from 'react'
import { PanResponder, Text, View } from 'react-native'
import Svg, { Circle, Path, Text as SvgText } from 'react-native-svg'
import * as Haptics from 'expo-haptics'
import { AlarmClock, BedDouble, Moon, Sun } from 'lucide-react-native'
import { DAY_MIN, grab, mod, minuteAt, sleepMinutes, snap, validSleep, wrapDelta, type DialPart } from '@legity/core/dial'
import { DEFAULT_GOAL_MIN } from '@legity/core/score'
import { useColors } from '../lib/theme'

const SIZE = 320
const C = SIZE / 2
const TRACK = 52 // width of the ring the arc travels on
const R = C - TRACK / 2 - 2 // centre line of the ring
const FACE = R - TRACK / 2 - 8 // radius of the clock face inside it
const HANDLE = 21 // radius of the touchable end caps

const pt = (min: number, r: number) => {
  const a = (min / DAY_MIN) * 2 * Math.PI
  return { x: C + r * Math.sin(a), y: C - r * Math.cos(a) }
}

function arcPath(from: number, to: number, r: number) {
  const a = pt(from, r)
  const b = pt(to, r)
  const large = sleepMinutes(from, to) > DAY_MIN / 2 ? 1 : 0
  return `M ${a.x} ${a.y} A ${r} ${r} 0 ${large} 1 ${b.x} ${b.y}`
}

export function formatClock(min: number) {
  const m = mod(min)
  const h24 = Math.floor(m / 60)
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12
  return `${h12}:${String(m % 60).padStart(2, '0')} ${h24 >= 12 ? 'pm' : 'am'}`
}

export function formatSpan(min: number) {
  const h = Math.floor(min / 60)
  const m = min % 60
  return m ? `${h} hr ${m} min` : `${h} hr`
}

/**
 * Bedtime/wake-up picker in the style of Apple's Sleep schedule: drag either end of the arc to change it, or drag the
 * middle to slide the whole block. Snaps to 5 minutes with a haptic tick per step (a firmer one on the hour).
 */
export function SleepDial({
  bed,
  wake,
  onChange,
  onDragging,
}: {
  bed: number
  wake: number
  onChange: (bed: number, wake: number) => void
  /** true while a finger is on the ring: lets the parent freeze page scrolling */
  onDragging?: (dragging: boolean) => void
}) {
  const c = useColors()
  const [live, setLive] = useState<DialPart | null>(null)
  const state = useRef({ bed, wake, onChange, onDragging })
  state.current = { bed, wake, onChange, onDragging }
  const drag = useRef<{ part: DialPart | null; lastM: number; acc: number; startBed: number; span: number }>({
    part: null,
    lastM: 0,
    acc: 0,
    startBed: 0,
    span: 0,
  })

  const pan = useMemo(() => {
    const at = (e: { nativeEvent: { locationX: number; locationY: number } }) => {
      const dx = e.nativeEvent.locationX - C
      const dy = e.nativeEvent.locationY - C
      return { m: minuteAt(dx, dy), r: Math.hypot(dx, dy) }
    }
    const apply = (nb: number, nw: number) => {
      const s = state.current
      if (nb === s.bed && nw === s.wake) return
      if (!validSleep(nb, nw)) return
      // a tick per step, a firmer one when either end lands on the hour
      if ((nb !== s.bed && nb % 60 === 0) || (nw !== s.wake && nw % 60 === 0)) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
      else void Haptics.selectionAsync()
      s.onChange(nb, nw)
    }
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onStartShouldSetPanResponderCapture: () => true,
      onMoveShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponderCapture: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        const { m, r } = at(e)
        const s = state.current
        // only the ring responds, not the clock face in the middle
        const part = r >= FACE - 4 && r <= C + 8 ? grab(m, s.bed, s.wake, 22) : null
        drag.current = { part, lastM: m, acc: 0, startBed: s.bed, span: mod(s.wake - s.bed) }
        setLive(part)
        s.onDragging?.(true)
        if (part) void Haptics.selectionAsync()
      },
      onPanResponderMove: (e) => {
        const d = drag.current
        if (!d.part) return
        const { m } = at(e)
        const s = state.current
        if (d.part === 'bed') apply(snap(m), s.wake)
        else if (d.part === 'wake') apply(s.bed, snap(m))
        else {
          d.acc += wrapDelta(d.lastM, m)
          const nb = snap(d.startBed + d.acc)
          apply(nb, mod(nb + d.span))
        }
        d.lastM = m
      },
      onPanResponderRelease: () => {
        setLive(null)
        state.current.onDragging?.(false)
      },
      onPanResponderTerminate: () => {
        setLive(null)
        state.current.onDragging?.(false)
      },
    })
  }, [])

  const span = sleepMinutes(bed, wake)
  const meets = span >= DEFAULT_GOAL_MIN
  const bedAt = pt(bed, R)
  const wakeAt = pt(wake, R)

  // hatch marks along the arc, every 10 minutes
  const hatch = useMemo(() => {
    let d = ''
    // stay clear of the icons in the rounded ends (about 45 minutes of arc each)
    for (let t = 50; t <= span - 50; t += 10) {
      const m = bed + t
      const a = pt(m, R - 15)
      const b = pt(m, R + 15)
      d += `M ${a.x} ${a.y} L ${b.x} ${b.y} `
    }
    return d
  }, [bed, span])

  const ticks = useMemo(() => {
    let d = ''
    for (let m = 0; m < DAY_MIN; m += 30) {
      const len = m % 60 === 0 ? 8 : 4
      const a = pt(m, FACE - 2)
      const b = pt(m, FACE - 2 - len)
      d += `M ${a.x} ${a.y} L ${b.x} ${b.y} `
    }
    return d
  }, [])

  const labels: { m: number; text: string; big?: boolean }[] = [
    { m: 0, text: '12', big: true },
    { m: 120, text: '2' },
    { m: 240, text: '4' },
    { m: 360, text: '6', big: true },
    { m: 480, text: '8' },
    { m: 600, text: '10' },
    { m: 720, text: '12', big: true },
    { m: 840, text: '2' },
    { m: 960, text: '4' },
    { m: 1080, text: '6', big: true },
    { m: 1200, text: '8' },
    { m: 1320, text: '10' },
  ]
  const suffix: Record<number, string> = { 0: 'AM', 360: 'AM', 720: 'PM', 1080: 'PM' }

  const Time = ({ icon: Icon, label, min, sub }: { icon: typeof BedDouble; label: string; min: number; sub: string }) => (
    <View style={{ alignItems: 'center', flex: 1, gap: 2 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Icon size={18} color={c.accent} strokeWidth={2} />
        <Text style={{ color: c.muted, fontSize: 14, fontWeight: '600', letterSpacing: 0.3 }}>{label}</Text>
      </View>
      <Text style={{ color: c.text, fontSize: 30, fontWeight: '700', letterSpacing: -0.5, fontVariant: ['tabular-nums'] }}>{formatClock(min)}</Text>
      <Text style={{ color: c.muted, fontSize: 14 }}>{sub}</Text>
    </View>
  )

  return (
    <View style={{ alignItems: 'center', gap: 18 }}>
      <View style={{ flexDirection: 'row', alignSelf: 'stretch' }}>
        <Time icon={BedDouble} label="BEDTIME" min={bed} sub={bed >= 12 * 60 ? 'Tonight' : 'After midnight'} />
        <Time icon={AlarmClock} label="WAKE UP" min={wake} sub="Tomorrow" />
      </View>

      <View style={{ width: SIZE, height: SIZE }}>
        <Svg width={SIZE} height={SIZE}>
          <Circle cx={C} cy={C} r={R} stroke={c.bg} strokeWidth={TRACK} fill="none" />
          <Circle cx={C} cy={C} r={FACE} fill={c.surface2} />
          <Path d={ticks} stroke={c.muted} strokeWidth={1.4} opacity={0.55} />
          {labels.map((l) => {
            const p = pt(l.m, FACE - 30)
            return (
              <SvgText
                key={l.m}
                x={p.x}
                y={p.y + (l.big ? 5 : 4)}
                fontSize={l.big ? 15 : 13}
                fontWeight={l.big ? '700' : '500'}
                fill={l.big ? c.text : c.muted}
                textAnchor="middle"
              >
                {l.text + (suffix[l.m] ?? '')}
              </SvgText>
            )
          })}
          <Path d={arcPath(bed, wake, R)} stroke={c.accent} strokeWidth={TRACK - 6} strokeLinecap="round" fill="none" opacity={live === 'move' ? 1 : 0.9} />
          <Path d={hatch} stroke={c.onAccent} strokeWidth={2} strokeLinecap="round" opacity={0.28} />
        </Svg>

        {/* icons sit in the arc's rounded ends */}
        <Icon at={bedAt} active={live === 'bed'}>
          <BedDouble size={22} color={c.onAccent} strokeWidth={2} />
        </Icon>
        <Icon at={wakeAt} active={live === 'wake'}>
          <AlarmClock size={22} color={c.onAccent} strokeWidth={2} />
        </Icon>
        <View pointerEvents="none" style={{ position: 'absolute', left: C - 11, top: C - FACE * 0.52 - 11 }}>
          <Moon size={22} color={c.accent} strokeWidth={2} fill={c.accent} />
        </View>
        <View pointerEvents="none" style={{ position: 'absolute', left: C - 11, top: C + FACE * 0.52 - 11 }}>
          <Sun size={22} color={c.gold} strokeWidth={2} fill={c.gold} />
        </View>

        {/* one transparent surface takes every touch, so locationX/Y are always relative to the dial */}
        <View style={{ position: 'absolute', left: 0, top: 0, width: SIZE, height: SIZE }} {...pan.panHandlers} />
      </View>

      <View style={{ alignItems: 'center', gap: 4 }}>
        <Text style={{ color: c.text, fontSize: 28, fontWeight: '700', letterSpacing: -0.4 }}>{formatSpan(span)}</Text>
        <Text style={{ color: c.muted, fontSize: 15, textAlign: 'center' }}>
          {meets ? 'This schedule meets your sleep goal.' : `This is shorter than the ${DEFAULT_GOAL_MIN / 60} hr sleep goal.`}
        </Text>
      </View>
    </View>
  )

  function Icon({ at, active, children }: { at: { x: number; y: number }; active: boolean; children: React.ReactNode }) {
    return (
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: at.x - HANDLE,
          top: at.y - HANDLE,
          width: HANDLE * 2,
          height: HANDLE * 2,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: active ? 1 : 0.95,
        }}
      >
        {children}
      </View>
    )
  }
}
