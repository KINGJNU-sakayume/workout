// 워치와 주고받는 것. 기준은 폰이고, 워치는 받은 운동에 자기가 한 것을 겹쳐 보여준다.
// 같은 규칙이 packages/WorkoutCore/Sources/WorkoutCore/WatchWorkout.swift에 있다. 둘이 같은지는 watch-cases.json으로 본다.
import { todayView } from './today.ts'
import type { AppState, Load, RecordFile } from './types.ts'
import { completeSet, isFinished, markDone, nextSet, setNumbers, skipRest, type Active } from './workout.ts'

/** 워치에서 한 것 하나. `id`가 같으면 같은 것이다. 시각은 1970년 기준 밀리초다. */
export type WatchEvent = {
  id: string
  type: 'complete' | 'numbers' | 'rest' | 'end'
  at: number
  setId?: string
  weight?: number | null
  reps?: number
  endsAt?: number
  exerciseId?: string
  name?: string
  load?: Load
}
/** 폰에서 이미 끝낸 운동이어도 기록을 찾거나 새로 만들 수 있게 함께 보낸다. */
export type WatchHead = Pick<Active, 'id' | 'planId' | 'routineId' | 'routineName' | 'date' | 'startedAt' | 'gym'>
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
  if (!set || set.done || e.reps === undefined) return a
  const weight = e.weight ?? null
  const next = weight === set.weight && e.reps === set.reps ? a : setNumbers(a, setId, { weight, reps: e.reps })
  if (e.type === 'numbers') return next
  const here = index === a.current || isFinished(a.exercises[a.current])
  return here && exercise.sets[nextSet(exercise)].id === setId ? completeSet({ ...next, current: index }, setId, e.at) : markDone(next, setId, e.at)
}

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
  const set = { id: e.setId, weight: e.weight ?? null, reps: e.reps }
  const known = record.exercises.some((x) => x.exerciseId === e.exerciseId)
  return {
    ...next,
    endedAt: new Date(Math.max(Date.parse(record.endedAt), e.at)).toISOString(),
    exercises: known ? record.exercises.map((x) => (x.exerciseId === e.exerciseId ? { ...x, sets: [...x.sets, set] } : x))
      : [...record.exercises, { exerciseId: e.exerciseId, name: e.name ?? '', load: e.load ?? 'weight', sets: [set] }],
  }
}

export function recordOf({ planId: _, ...head }: WatchHead): RecordFile {
  return { ...head, kind: 'routine', endedAt: head.startedAt, exercises: [], memos: [] }
}

export function workoutForWatch(a: Active) {
  const { id, planId, routineId, routineName, date, startedAt, gym } = a
  return {
    head: { id, ...(planId ? { planId } : {}), routineId, routineName, date, startedAt, gym },
    exercises: a.exercises.map(({ exercise, sets, rest, rule }) => ({
      id: exercise.id, name: exercise.name, load: exercise.load, step: exercise.step, rest, rule,
      sets: sets.map((s) => ({ id: s.id, weight: s.weight, reps: s.reps, done: s.done })),
    })),
    current: a.current,
    rest: a.rest,
    applied: a.watchEvents ?? [],
  }
}

/** 운동 중이 아닐 때 워치에 보일 글. */
export function idleOf(state: AppState, records: RecordFile[], today: string): { date: string; title: string; note: string } {
  const start = '폰에서 시작하세요'
  if (state.routines.length === 0) return { date: today, title: '', note: start }
  const { plan, name, done } = todayView(state, records, today)
  return { date: today, title: `오늘은 ${name}`, note: plan.kind === 'routine' && !done ? start : '' }
}
