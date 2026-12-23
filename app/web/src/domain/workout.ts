// 운동을 시작해서 끝낼 때까지의 규칙. 저장과 화면은 모른다.
import { todayExercises } from './numbers.ts'
import { unitOf, weightless, type AppState, type DoneExercise, type Exercise, type Memo, type RecordFile, type Rule, type SetNumbers } from './types.ts'

export type ActiveSet = SetNumbers & { id: string; done: boolean; doneAt?: number }
export type ActiveExercise = { exercise: Exercise; sets: ActiveSet[]; rest: number; rule?: Rule; note?: string }
/** 남은 초가 아니라 끝나는 시각(1970년 기준 밀리초)을 담는다. */
export type Rest = { setId: string; endsAt: number; total: number }
export type Adjustment = { exerciseId: string; bySetId: string; before: ActiveSet[]; text: string }
export type Active = {
  id: string
  planId?: string
  routineId: string
  routineName: string
  /** 시작한 날. 자정을 넘겨도 바뀌지 않는다. */
  date: string
  startedAt: string
  gym: string
  exercises: ActiveExercise[]
  current: number
  memos: Memo[]
  rest?: Rest
  adjustment?: Adjustment
  /** 이미 넣은 워치의 체크. */
  watchEvents?: string[]
}

export function localDate(d: Date): string {
  const two = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
}

export function start(state: AppState, routineId: string, records: RecordFile[], now: Date, newId: () => string): Active {
  const { planId, list } = todayExercises(state, routineId, records, localDate(now))
  return {
    id: newId(),
    planId,
    routineId,
    routineName: state.routines.find((routine) => routine.id === routineId)?.name ?? '',
    date: localDate(now),
    startedAt: now.toISOString(),
    gym: state.gym,
    exercises: list.map(({ sets, ...rest }) => ({
      ...rest,
      sets: sets.map((s) => ({ ...s, id: newId(), done: false })),
    })),
    current: 0,
    memos: [],
  }
}

export const isFinished = (e: ActiveExercise) => e.sets.every((s) => s.done)
/** 지금 할 세트의 자리. 모두 마쳤으면 -1. */
export const nextSet = (e: ActiveExercise) => e.sets.findIndex((s) => !s.done)

/** 무게를 정해야 마칠 수 있는 세트. 맨몸은 원래 무게가 없다. */
export const needsWeight = (e: ActiveExercise, set: ActiveSet) => !weightless(e.exercise.load) && set.weight === null

/** −와 +가 한 번에 바꾸는 횟수나 초. */
export const repStep = (load: Exercise['load']) => (load === 'time' ? 5 : 1)

const FIRST_WEIGHT = 20
/** 비어 있으면 −와 + 모두 20kg에서 시작한다. */
export const stepWeight = (weight: number | null, by: 1 | -1, step: number) => (weight === null ? FIRST_WEIGHT : weight + by * step)

function withSets(a: Active, index: number, change: (sets: ActiveSet[]) => ActiveSet[]): Active {
  return { ...a, exercises: a.exercises.map((e, i) => (i === index ? { ...e, sets: change(e.sets) } : e)) }
}

function find(a: Active, setId: string): { exercise: number; set: number } | undefined {
  for (const [exercise, e] of a.exercises.entries()) {
    const set = e.sets.findIndex((s) => s.id === setId)
    if (set >= 0) return { exercise, set }
  }
}

function isEasier(load: Exercise['load'], to: SetNumbers, from: SetNumbers): boolean {
  if (!weightless(load) && from.weight !== null && to.weight !== null && to.weight !== from.weight) {
    return load === 'assist' ? to.weight > from.weight : to.weight < from.weight
  }
  return to.reps < from.reps
}

function adjust(a: Active, index: number, setIndex: number): Active {
  const { exercise, sets, rule } = a.exercises[index]
  if (!rule || rule.set !== setIndex + 1 || sets[setIndex].reps >= rule.below) return a
  const left = sets.filter((s) => !s.done)
  const to: SetNumbers = { weight: weightless(exercise.load) ? null : rule.weight, reps: rule.reps }
  if (left.length === 0 || !left.every((s) => isEasier(exercise.load, to, s))) return a
  const unit = unitOf(exercise.load)
  const target = `${to.weight === null ? '' : `${to.weight}kg `}${to.reps}${unit}`
  return {
    ...withSets(a, index, (all) => all.map((s) => (s.done ? s : { ...s, ...to }))),
    adjustment: {
      exerciseId: exercise.id, bySetId: sets[setIndex].id, before: left,
      text: `${sets[setIndex].reps}${unit}라서 남은 세트를 ${target}로 바꿨어요`,
    },
  }
}

/** 지금 운동의 지금 세트만, 무게를 정한 뒤에 마칠 수 있다. */
export function completeSet(a: Active, setId: string, now: number): Active {
  const at = find(a, setId)
  if (!at || at.exercise !== a.current || at.set !== nextSet(a.exercises[at.exercise])) return a
  if (needsWeight(a.exercises[at.exercise], a.exercises[at.exercise].sets[at.set])) return a
  let next = withSets(a, at.exercise, (sets) => sets.map((s) => (s.id === setId ? { ...s, done: true, doneAt: now } : s)))
  next = adjust(next, at.exercise, at.set)
  const { rest: total } = a.exercises[at.exercise]
  const unfinished = next.exercises.findIndex((e) => !isFinished(e))
  if (unfinished < 0) return skipRest(next)
  // 운동을 마치면 목록 위에서부터 끝내지 않은 첫 운동으로 간다.
  const current = isFinished(next.exercises[at.exercise]) ? unfinished : next.current
  return { ...next, current, rest: { setId, endsAt: now + total * 1000, total } }
}

/** 차례가 아닌 세트를 늦게 마친 것으로 적는다. 하던 운동과 쉬는 시간은 그대로 둔다. */
export function markDone(a: Active, setId: string, now: number): Active {
  const at = find(a, setId)
  if (!at) return a
  const next = withSets(a, at.exercise, (sets) => sets.map((s) => (s.id === setId ? { ...s, done: true, doneAt: now } : s)))
  const unfinished = next.exercises.findIndex((e) => !isFinished(e))
  if (unfinished < 0) return skipRest(next)
  const finishedNow = at.exercise === a.current && isFinished(next.exercises[a.current])
  return finishedNow ? { ...next, current: unfinished } : next
}

export function uncheckSet(a: Active, setId: string): Active {
  const at = find(a, setId)
  if (!at || !a.exercises[at.exercise].sets[at.set].done) return a
  let next = a.adjustment?.bySetId === setId ? undoAdjustment(a) : a
  if (next.rest?.setId === setId) next = skipRest(next)
  return withSets(next, at.exercise, (sets) => sets.map((s) => (s.id === setId ? { ...s, done: false, doneAt: undefined } : s)))
}

export function setNumbers(a: Active, setId: string, n: SetNumbers): Active {
  const at = find(a, setId)
  if (!at) return a
  const to: SetNumbers = { weight: n.weight === null ? null : Math.max(0, n.weight), reps: Math.max(1, n.reps) }
  // 비어 있던 무게를 정하면 비어 있는 다른 세트에도 넣는다.
  const filling = a.exercises[at.exercise].sets[at.set].weight === null
  return withSets(a, at.exercise, (sets) => sets.map((s) =>
    s.id === setId ? { ...s, ...to } : filling && !s.done && s.weight === null ? { ...s, weight: to.weight } : s))
}

/** 아직 하지 않은 세트만 원래 숫자로 돌린다. */
export function undoAdjustment(a: Active): Active {
  const { adjustment, ...rest } = a
  if (!adjustment) return a
  const index = a.exercises.findIndex((e) => e.exercise.id === adjustment.exerciseId)
  return withSets(rest, index, (sets) => sets.map((s) =>
    s.done ? s : adjustment.before.find((before) => before.id === s.id) ?? s))
}

export function goTo(a: Active, index: number): Active {
  return a.exercises[index] ? { ...a, current: index } : a
}

export function isResting(a: Active, now: number): boolean {
  return a.rest !== undefined && a.rest.endsAt > now
}

export function changeRest(a: Active, seconds: number, now: number): Active {
  if (!a.rest || !isResting(a, now)) return a
  return { ...a, rest: { ...a.rest, endsAt: Math.max(now, a.rest.endsAt + seconds * 1000) } }
}

export function skipRest(a: Active): Active {
  const { rest: _, ...next } = a
  return next
}

/** 운동 하나에 붙인다. 몇 세트 뒤였는지와 그 세트의 숫자는 여기서 넣는다. */
export function addMemo(a: Active, text: string, newId: () => string, index = a.current): Active {
  if (!text.trim()) return a
  const { exercise, sets } = a.exercises[index]
  const done = sets.filter((s) => s.done)
  const last = done.at(-1)
  return { ...a, memos: [...a.memos, {
    id: newId(), exerciseId: exercise.id, name: exercise.name, afterSet: done.length,
    weight: last?.weight ?? null, reps: last?.reps ?? null, text: text.trim(),
  }] }
}

/** 마지막 세트 뒤로 이만큼 지나 끝냈으면 끝내기를 잊은 것으로 본다. */
const FORGOTTEN = 60 * 60_000

export function finish(a: Active, now: Date): RecordFile | null {
  const exercises = a.exercises.flatMap(({ exercise, sets, note }): DoneExercise[] => {
    const done = sets.filter((s) => s.done).map(({ id, weight, reps }) => ({ id, weight, reps }))
    return done.length ? [{ exerciseId: exercise.id, name: exercise.name, load: exercise.load, sets: done, ...(note ? { note } : {}) }] : []
  })
  if (exercises.length === 0 && a.memos.length === 0) return null
  const last = Math.max(...a.exercises.flatMap((e) => e.sets.map((s) => s.doneAt ?? 0)), Date.parse(a.startedAt))
  const endedAt = now.getTime() - last > FORGOTTEN ? new Date(last) : now
  return {
    id: a.id, kind: 'routine', routineId: a.routineId, routineName: a.routineName, date: a.date,
    startedAt: a.startedAt, endedAt: endedAt.toISOString(), gym: a.gym, exercises, memos: a.memos,
    ...(a.watchEvents ? { watchEvents: a.watchEvents } : {}),
  }
}
