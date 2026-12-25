// 워치와 주고받는 것. 기준은 폰이고, 워치는 받은 운동에 자기가 한 것을 겹쳐 보여준다.
// 같은 규칙이 packages/WorkoutCore/Sources/WorkoutCore/WatchWorkout.swift에 있다. 둘이 같은지는 watch-cases.json으로 본다.
import { measureOf, type Measure } from './cardio.ts'
import { todayView } from './today.ts'
import type { AppState, Load, RecordFile, SetNumbers } from './types.ts'
import { doneCardio, doneSet, isFinished, pauseTimer, resumeTimer, reviveSet, setNumbers, setTimer, skipRest, type Active } from './workout.ts'

/** 워치에서 한 것 하나. `id`가 같으면 같은 것이다. 시각은 1970년 기준 밀리초다. */
export type WatchEvent = {
  id: string
  /** timer는 유산소나 버티는 운동을 재기 시작하거나 끝나는 시각을 바꾼 것이다. pause와 resume은 유산소를 멈추고 계속한 것이다. */
  type: 'complete' | 'numbers' | 'rest' | 'timer' | 'pause' | 'resume' | 'end'
  at: number
  setId?: string
  weight?: number | null
  reps?: number
  incline?: number | null
  speed?: number | null
  /** 유산소의 3초를 세다가 바로 시작한 시각. */
  startsAt?: number
  endsAt?: number
  exerciseId?: string
  name?: string
  /** 구간 러닝의 구간 이름. */
  section?: string
  load?: Load
}
/** 워치가 지금 재야 하는 종류. 근력운동 날도 유산소로 시작하거나 유산소를 하는 중이면 그 종류다. */
export function measureNow(a: Active): Measure {
  const going = a.timer && a.exercises.find((e) => e.sets.some((s) => s.id === a.timer!.setId))
  const fresh = a.exercises.every((e) => e.sets.every((s) => !s.done))
  const { exercise } = going ?? (a.kind ? a.exercises[0] : a.exercises[a.current])
  return exercise.load === 'cardio' && (a.kind || going || fresh) ? measureOf(exercise.id) : 'strength'
}

/** 폰에서 이미 끝낸 운동이어도 기록을 찾거나 새로 만들 수 있게 함께 보낸다. */
export type WatchHead = Pick<Active, 'id' | 'planId' | 'kind' | 'routineId' | 'routineName' | 'date' | 'startedAt' | 'gym'>
export type WatchBatch = { workout: WatchHead; events: WatchEvent[] }

function change(a: Active, e: WatchEvent): Active {
  const setId = e.setId ?? ''
  if (e.type === 'rest') {
    if (a.rest?.setId !== setId || e.endsAt === undefined) return a
    return e.endsAt <= e.at ? skipRest(a) : { ...a, rest: { ...a.rest, endsAt: e.endsAt } }
  }
  const index = a.exercises.findIndex((x) => x.sets.some((s) => s.id === setId))
  const exercise = a.exercises[index]
  const set = exercise?.sets.find((s) => s.id === setId)
  if (!set && e.type === 'complete' && e.reps !== undefined) return reviveSet(a, e.exerciseId, { ...numbersOf(e), reps: Math.max(1, e.reps), id: setId }, e.at)
  if (!set || set.done) return a
  if (e.type === 'timer') return e.endsAt === undefined ? a : setTimer(a, setId, e.at, e.endsAt, e.startsAt)
  if (e.type === 'pause') return a.timer?.setId === setId ? pauseTimer(a, e.at) : a
  if (e.type === 'resume') return a.timer?.setId === setId ? resumeTimer(a, e.at) : a
  if (e.reps === undefined) return a
  if (exercise.exercise.load === 'cardio') {
    return e.type === 'numbers' ? setNumbers(a, setId, { weight: null, reps: e.reps })
      : doneCardio(isFinished(a.exercises[a.current]) ? { ...a, current: index } : a, setId, e.reps, e.at)
  }
  const weight = e.weight ?? null
  // 고친 것은 `numbers`로 먼저 온다. 마칠 때 숫자가 다르면 폰에서 그 사이 고친 것이므로 아래 세트는 건드리지 않는다.
  return e.type === 'numbers' ? setNumbers(a, setId, { weight, reps: e.reps }) : doneSet(a, setId, { weight, reps: e.reps }, e.at)
}

const numbersOf = (e: WatchEvent): SetNumbers => ({
  ...(e.section && { name: e.section }), weight: e.weight ?? null, reps: e.reps ?? 1, ...(e.incline != null && { incline: e.incline }), ...(e.speed != null && { speed: e.speed }),
})

/** 이미 넣은 것은 다시 넣지 않는다. 폰에서 취소한 체크가 늦게 다시 와도 살아나지 않는다. */
export function applyWatch(a: Active, e: WatchEvent): Active {
  if (a.watchEvents?.includes(e.id)) return a
  return { ...change(a, e), watchEvents: [...(a.watchEvents ?? []), e.id] }
}

/** 폰에서 끝낸 뒤에 온 체크를 기록에 넣는다. */
export function addToRecord(record: RecordFile, e: WatchEvent): RecordFile {
  if (record.watchEvents?.includes(e.id)) return record
  const next = { ...record, watchEvents: [...(record.watchEvents ?? []), e.id] }
  if (e.type !== 'complete' || !e.setId || !e.exerciseId || e.reps === undefined) return next
  if (record.exercises.some((x) => x.sets.some((s) => s.id === e.setId))) return next
  const set = { id: e.setId, ...numbersOf(e) }
  const known = record.exercises.some((x) => x.exerciseId === e.exerciseId)
  return {
    ...next,
    endedAt: new Date(Math.max(Date.parse(record.endedAt), e.at)).toISOString(),
    exercises: known ? record.exercises.map((x) => (x.exerciseId === e.exerciseId ? { ...x, sets: [...x.sets, set] } : x))
      : [...record.exercises, { exerciseId: e.exerciseId, name: e.name ?? '', load: e.load ?? 'weight', sets: [set] }],
  }
}

export function recordOf({ planId: _, kind, routineId, routineName, ...head }: WatchHead): RecordFile {
  if (kind) return { ...head, kind, endedAt: head.startedAt, exercises: [], memos: [] }
  return { routineId, routineName, ...head, kind: 'routine', endedAt: head.startedAt, exercises: [], memos: [] }
}

export function workoutForWatch(a: Active) {
  const { id, planId, kind, routineId, routineName, date, startedAt, gym } = a
  return {
    head: { id, ...(planId ? { planId } : {}), ...(kind ? { kind } : {}), routineId, routineName, date, startedAt, gym },
    exercises: a.exercises.map(({ exercise, sets, rest, rule }) => ({
      id: exercise.id, name: exercise.name, load: exercise.load, step: exercise.step, rest, rule,
      ...(exercise.fields ? { fields: exercise.fields } : {}),
      sets: sets.map((s) => ({ id: s.id, ...(s.name && { name: s.name }), weight: s.weight, reps: s.reps, done: s.done, ...(s.incline != null && { incline: s.incline }), ...(s.speed != null && { speed: s.speed }), ...(s.legs && { legs: s.legs }) })),
    })),
    current: a.current,
    rest: a.rest,
    timer: a.timer,
    ...(a.overAt !== undefined && { overAt: a.overAt }),
    applied: a.watchEvents ?? [],
  }
}

export type WatchIdle = { date: string; title: string; note: string; name?: string; state?: 'ready' | 'rest' | 'done' }

/** 운동 중이 아닐 때 워치에 보일 것. `title`과 `note`는 `name`을 모르는 옛 워치 앱이 쓴다. */
export function idleOf(state: AppState, records: RecordFile[], today: string): WatchIdle {
  const start = '폰에서 시작하세요'
  if (state.routines.length === 0) return { date: today, title: '', note: start }
  const { plan, name, done } = todayView(state, records, today)
  const now = done ? 'done' : plan.kind === 'rest' ? 'rest' : 'ready'
  return { date: today, title: `오늘은 ${name}`, note: now === 'ready' ? start : '', name, state: now }
}
