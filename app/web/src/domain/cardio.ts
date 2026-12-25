// 유산소의 값. 시간은 다른 운동의 횟수 자리(reps)에 초로 담고, 화면에는 분으로 쓴다.
import type { CardioField, Exercise, SetNumbers } from './types.ts'

export const CARDIO_PART = '유산소'
/** 러닝 날에 하는 운동. */
export const RUN_EXERCISE = 'indoor-run'
export const CARDIO: Exercise[] = [
  { id: 'cycle', name: '사이클', part: CARDIO_PART, load: 'cardio', step: 0, fields: ['distance'], start: { reps: 300 } },
  { id: 'incline-walk', name: '인클라인 걷기', part: CARDIO_PART, load: 'cardio', step: 0, fields: ['incline', 'speed'], start: { reps: 1200, incline: 4, speed: 3 } },
  { id: 'indoor-walk', name: '실내 걷기', part: CARDIO_PART, load: 'cardio', step: 0, fields: ['speed'], start: { reps: 1800, speed: 3 } },
  { id: RUN_EXERCISE, name: '실내 달리기', part: CARDIO_PART, load: 'cardio', step: 0, fields: ['speed'], start: { reps: 1800, speed: 8 } },
]

/** 워치가 재는 운동의 종류. */
export type Measure = 'strength' | 'run' | 'walk' | 'cycle'
export const measureOf = (exerciseId: string): Measure => (exerciseId === RUN_EXERCISE ? 'run' : exerciseId === 'cycle' ? 'cycle' : 'walk')
/** 따로 하는 유산소로 처음에 권하는 것. */
export const SOLO_EXERCISE = 'incline-walk'

/** 화면에서 맞추는 값 하나. 시간은 분이다. */
export type Dial = CardioField | 'minutes'
export const DIALS: Record<Dial, { name: string; unit: string; step: number; min: number; max: number }> = {
  incline: { name: '경사', unit: '%', step: 0.5, min: 0, max: 99 },
  speed: { name: '속도', unit: 'km/h', step: 0.1, min: 0.1, max: 99 },
  minutes: { name: '시간', unit: '분', step: 1, min: 1, max: 99 },
  distance: { name: '거리', unit: 'km', step: 0.1, min: 0, max: 999 },
}
const tenth = (value: number) => Math.round(value * 10) / 10
const fit = (dial: Dial, value: number) => Math.min(DIALS[dial].max, Math.max(DIALS[dial].min, tenth(value)))

/** 초를 1~99분의 초로 맞춘다. 1분이 안 됐으면 1분이다. */
export const wholeMinutes = (seconds: number) => fit('minutes', Math.round(seconds / 60)) * 60

/** 시작하기 전에 정하는 값. */
export const beforeFields = (e: Exercise): ('incline' | 'speed')[] => (['incline', 'speed'] as const).filter((f) => e.fields?.includes(f))
export const beforeDials = (e: Exercise): Dial[] => [...beforeFields(e), 'minutes']
export const asksDistance = (e: Exercise) => e.fields?.includes('distance') ?? false

export const dialValue = (n: SetNumbers, dial: Dial): number | null => (dial === 'minutes' ? Math.round(n.reps / 60) : n[dial] ?? null)
export const withDial = (n: SetNumbers, dial: Dial, value: number): SetNumbers =>
  dial === 'minutes' ? { ...n, reps: wholeMinutes(value * 60) } : { ...n, [dial]: fit(dial, value) }

/** −와 +. 비어 있으면 그 운동의 처음 값에서 시작한다. 저장된 목록에는 예전 처음 값이 남아 있어 여기의 값을 먼저 쓴다. */
export function stepDial(e: Exercise, n: SetNumbers, dial: Dial, by: 1 | -1): SetNumbers {
  const value = dialValue(n, dial)
  const start = CARDIO.find((c) => c.id === e.id)?.start ?? e.start
  const first = dial === 'incline' || dial === 'speed' ? start?.[dial] : undefined
  return withDial(n, dial, value === null && first !== undefined ? first : (value ?? 0) + by * DIALS[dial].step)
}

export const dialText = (dial: Dial, value: number | null) =>
  value === null ? '–' : dial === 'speed' || dial === 'distance' ? value.toFixed(1) : `${value}`

/** 그 운동이 쓰는 값만 남긴다. 거리는 끝난 뒤에 따로 적는다. */
export function cardioNumbers(e: Exercise, n: SetNumbers | undefined): SetNumbers {
  const kept: SetNumbers = { weight: null, reps: wholeMinutes(n?.reps ?? e.start?.reps ?? 1800) }
  for (const field of beforeFields(e)) kept[field] = typeof n?.[field] === 'number' ? fit(field, n[field]!) : null
  return kept
}

/** 10%, 5.0km/h, 20분. 비어 있는 값은 쓰지 않는다. */
export function cardioText(n: SetNumbers, dials: Dial[] = ['incline', 'speed', 'minutes', 'distance']): string {
  return dials.filter((d) => dialValue(n, d) !== null).map((d) => dialText(d, dialValue(n, d)) + DIALS[d].unit).join(', ')
}

/** 도중에 경사나 속도를 바꿨으면 바꾼 곳에서 나눈다. 시간을 분으로 맞추며 짧아졌으면 뒤에서 자른다. */
export function partsOf({ legs, ...last }: SetNumbers): SetNumbers[] {
  if (!legs?.length) return [last]
  let left = last.reps
  const parts: SetNumbers[] = []
  for (const { seconds, ...numbers } of legs) {
    const reps = Math.min(seconds, left)
    if (reps > 0) parts.push({ weight: null, reps, ...numbers, ...(last.name && { name: last.name }) })
    left -= reps
  }
  return left > 0 ? [...parts, { ...last, reps: left }] : parts
}

/** 나눈 것을 분으로 쓸 수 있게 맞춘다. 모두 더하면 전체 시간과 같다. */
export function minuteParts(n: SetNumbers): SetNumbers[] {
  let end = 0
  let told = 0
  const parts = partsOf(n).flatMap((part) => {
    end += part.reps
    const reps = Math.round(end / 60) * 60 - told
    told += reps
    return reps > 0 ? [{ ...part, reps }] : []
  })
  return parts.length ? parts : partsOf(n)
}

/** 적은 거리, 없으면 속도 × 시간. */
export function kilometers(n: SetNumbers): number | null {
  if (n.distance != null) return n.distance
  const parts = partsOf(n).filter((p) => p.speed)
  return parts.length ? parts.reduce((sum, p) => sum + p.speed! * p.reps, 0) / 3600 : null
}

/** 이미 쓰던 앱에도 네 운동을 넣는다. 이름을 바꾼 것은 그대로 둔다. */
export function withCardio<T extends { exercises: Exercise[] }>(state: T): T {
  const missing = CARDIO.filter((c) => !state.exercises.some((e) => e.id === c.id))
  return missing.length ? { ...state, exercises: [...state.exercises, ...missing] } : state
}
