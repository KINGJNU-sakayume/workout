// 숫자와 기록을 화면의 글로 바꾼다.
import { cardioText } from './cardio.ts'
import { unitOf, type Load, type RecordFile, type SetNumbers } from './types.ts'
import { nextSet, type Active } from './workout.ts'

export function clock(seconds: number): string {
  const two = (n: number) => String(n).padStart(2, '0')
  const h = Math.floor(seconds / 3600)
  const m = Math.floor(seconds / 60) % 60
  return h ? `${h}:${two(m)}:${two(seconds % 60)}` : `${m}:${two(seconds % 60)}`
}

/** 유산소의 남은 시간. 한 시간이 넘어도 분으로 써서 자리가 늘지 않는다. */
export const leftClock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

export function numbersText(n: SetNumbers, load: Load): string {
  if (load === 'cardio') return cardioText(n)
  return (n.weight === null ? '' : `${n.weight}kg `) + `${n.reps}${unitOf(load)}`
}

/** 다음 걷기 5.0km/h, 5분 */
export const nextSection = (s: SetNumbers) => ['다음', s.name, cardioText(s)].filter(Boolean).join(' ')

/** 쉬는 시간이 끝나면 할 것. 두고 간 운동으로 돌아갈 때는 몇 세트부터인지 알려 준다. */
export function nextText(a: Active): string {
  const e = a.exercises[a.current]
  const at = nextSet(e)
  if (at < 0) return ''
  const continues = e.sets.some((s) => s.id === a.rest?.setId)
  return at > 0 && !continues ? `다음 ${e.exercise.name}, ${at + 1}세트부터` : `다음 ${numbersText(e.sets[at], e.exercise.load)}`
}

/** 지난번 40kg 10, 10, 9회. 무게가 바뀐 곳에서만 무게를 다시 쓴다. */
export function lastText(sets: SetNumbers[] | undefined, load: Load): string {
  if (!sets) return '처음 하는 운동'
  // 구간이 여럿이면 모두 더한 시간만 쓴다.
  if (load === 'cardio') return `지난번 ${sets.length > 1 ? `${Math.round(sets.reduce((sum, s) => sum + s.reps, 0) / 60)}분` : cardioText(sets[0])}`
  const parts = sets.map((s, i) => (s.weight !== null && s.weight !== sets[i - 1]?.weight ? `${s.weight}kg ${s.reps}` : `${s.reps}`))
  return `지난번 ${parts.join(', ')}${unitOf(load)}`
}

export function pastMemo(records: RecordFile[], exerciseId: string): { date: string; text: string } | undefined {
  const latest = records.filter((r) => r.memos.some((m) => m.exerciseId === exerciseId))
    .sort((x, y) => Date.parse(y.startedAt) - Date.parse(x.startedAt))[0]
  if (!latest) return
  const [, month, day] = latest.date.split('-').map(Number)
  return { date: `${month}월 ${day}일`, text: latest.memos.filter((m) => m.exerciseId === exerciseId).map((m) => m.text).join('\n') }
}

/** 받침이 있으면 을, 없으면 를. */
export function withObject(name: string): string {
  const code = name.charCodeAt(name.length - 1) - 0xac00
  return name + (code >= 0 && code < 11172 && code % 28 !== 0 ? '을' : '를')
}
