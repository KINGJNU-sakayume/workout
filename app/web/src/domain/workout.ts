// 운동을 시작해서 끝낼 때까지의 규칙. 저장과 화면은 모른다.
import { asksDistance, beforeFields, cardioNumbers, RUN_EXERCISE, wholeMinutes } from './cardio.ts'
import { currentGoal, lastSets, todayExercises } from './numbers.ts'
import { soloNumbers } from './preset.ts'
import { isTimed, unitOf, weightless, type AppState, type DoneExercise, type Exercise, type Memo, type Planned, type RecordFile, type Rule, type SetNumbers } from './types.ts'

export type ActiveSet = SetNumbers & { id: string; done: boolean; doneAt?: number }
export type ActiveExercise = { exercise: Exercise; sets: ActiveSet[]; rest: number; rule?: Rule; note?: string }
/** 남은 초가 아니라 끝나는 시각(1970년 기준 밀리초)을 담는다. */
export type Rest = { setId: string; endsAt: number; total: number }
/** 재고 있는 유산소나 버티는 운동. 화면을 끄거나 앱이 꺼져도 맞게 끝나는 시각을 담는다. 유산소는 3초를 세는 동안 `startedAt`이 아직 오지 않았다. */
export type Timer = { setId: string; startedAt: number; endsAt: number; /** 유산소를 멈춘 시각. 계속하면 멈춘 만큼 두 시각을 늦춘다. */ pausedAt?: number }
export type Adjustment = { exerciseId: string; bySetId: string; before: ActiveSet[]; text: string }
export type Active = {
  id: string
  planId?: string
  /** 러닝 날이나 따로 하는 유산소면 있다. 그때 routineId는 비어 있다. */
  kind?: 'run' | 'cardio'
  routineId: string
  routineName: string
  /** 시작한 날. 자정을 넘겨도 바뀌지 않는다. */
  date: string
  startedAt: string
  gym: string
  exercises: ActiveExercise[]
  current: number
  memos: Memo[]
  planned?: Planned[]
  rest?: Rest
  timer?: Timer
  adjustment?: Adjustment
  /** 러닝이나 따로 하는 유산소의 시간이 다 된 시각. 직접 `마치기`를 누른 것에는 없다. */
  overAt?: number
  /** 직접 마쳐서 하지 않은 구간. `마치기`를 되돌리면 돌아온다. */
  dropped?: ActiveSet[]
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
    planned: list.map(({ exercise, sets }) => ({ exerciseId: exercise.id, name: exercise.name, sets })),
  }
}

/** 러닝 날. 아직 쓰지 않은 목표, 지난 러닝의 구간, 처음 숫자 순서로 고른다. */
export function startRun(state: AppState, records: RecordFile[], now: Date, newId: () => string, name: string): Active | null {
  const a = startCardio(state, records, now, newId, name, 'run', RUN_EXERCISE)
  const goal = currentGoal(state)
  const sections = goal?.sets ?? state.runSections ?? lastSets(records, RUN_EXERCISE, 'run')
  if (!a || !sections) return a
  const { exercise } = a.exercises[0]
  return {
    ...withSets(a, 0, () => sections.map((s) => ({ ...(s.name && { name: s.name }), ...cardioNumbers(exercise, s), id: newId(), done: false }))),
    ...(goal && { planId: goal.id }),
  }
}

/** 유산소 하나만 하는 운동. 정해 둔 숫자가 없으면 같은 종류의 기록에서만 지난번 숫자를 찾는다. */
export function startCardio(state: AppState, records: RecordFile[], now: Date, newId: () => string, name: string, kind: 'run' | 'cardio', exerciseId: string): Active | null {
  const exercise = state.exercises.find((e) => e.id === exerciseId && e.load === 'cardio')
  if (!exercise) return null
  const numbers = kind === 'cardio' ? soloNumbers(state, records, exercise) : cardioNumbers(exercise, lastSets(records, exerciseId, kind)?.[0])
  return {
    id: newId(), kind, routineId: '', routineName: name, date: localDate(now), startedAt: now.toISOString(), gym: state.gym,
    exercises: [{ exercise, sets: [{ ...numbers, id: newId(), done: false }], rest: 0 }], current: 0, memos: [],
  }
}

export const isFinished = (e: ActiveExercise) => e.sets.every((s) => s.done)
/** 지금 할 세트의 자리. 모두 마쳤으면 -1. */
export const nextSet = (e: ActiveExercise) => e.sets.findIndex((s) => !s.done)

/** 무게를 정해야 마칠 수 있는 세트. 맨몸은 원래 무게가 없다. */
export const needsWeight = (e: ActiveExercise, set: ActiveSet) => !weightless(e.exercise.load) && set.weight === null

/** 시작하기 전에 정해야 하는 유산소의 값 가운데 첫 번째 빈 것. */
export const missingField = (e: ActiveExercise, set: ActiveSet) => beforeFields(e.exercise).find((f) => set[f] == null)
/** 끝낸 뒤 거리를 아직 묻지 않은 유산소. */
export const awaitsDistance = (e: ActiveExercise) => asksDistance(e.exercise) && e.sets[0].done && e.sets[0].distance === undefined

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
  if (a.exercises[at.exercise].exercise.load === 'cardio') return a
  if (needsWeight(a.exercises[at.exercise], a.exercises[at.exercise].sets[at.set])) return a
  let next = withSets(leaveDistance(a), at.exercise, (sets) => sets.map((s) => (s.id === setId ? { ...s, done: true, doneAt: now } : s)))
  next = adjust(next, at.exercise, at.set)
  if (next.timer?.setId === setId) next = withoutTimer(next)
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
  let next = withSets(a, at.exercise, (sets) => sets.map((s) => (s.id === setId ? { ...s, done: true, doneAt: now } : s)))
  if (next.timer?.setId === setId) next = withoutTimer(next)
  const unfinished = next.exercises.findIndex((e) => !isFinished(e))
  if (unfinished < 0) return skipRest(next)
  const finishedNow = at.exercise === a.current && isFinished(next.exercises[a.current])
  return finishedNow ? { ...next, current: unfinished } : next
}

export function uncheckSet(a: Active, setId: string): Active {
  const at = find(a, setId)
  if (!at || !a.exercises[at.exercise].sets[at.set].done) return a
  // 하는 중인 러닝의 끝난 구간은 잘못 눌러도 풀리지 않는다.
  if (a.exercises[at.exercise].exercise.load === 'cardio' && a.exercises[at.exercise].sets.some((s) => s.id === a.timer?.setId)) return a
  let next = a.adjustment?.bySetId === setId ? undoAdjustment(a) : a
  if (next.rest?.setId === setId) next = skipRest(next)
  const cardio = a.exercises[at.exercise].exercise.load === 'cardio'
  const { overAt: _, dropped = [], ...going } = next
  next = cardio || !next.dropped ? going : { ...going, dropped }
  return withSets(next, at.exercise, (sets) => [
    ...sets.map((s) => (s.id === setId ? { ...s, done: false, doneAt: undefined, distance: undefined, legs: undefined } : s)),
    ...(cardio ? dropped.filter((d) => !sets.some((s) => s.id === d.id)) : []),
  ])
}

/** 시작하지 않은 러닝. 이때만 구간을 더하고 뺀다. */
const isFreshRun = (a: Active, e: ActiveExercise) => a.kind === 'run' && !a.timer && e.sets.every((s) => !s.done)

/** 마지막 세트와 같은 숫자로 하나 더 한다. 러닝의 구간이 아닌 유산소는 늘 한 번이다. */
export function addSet(a: Active, index: number, newId: () => string): Active {
  const e = a.exercises[index]
  const last = e?.sets.at(-1)
  if (!last) return a
  if (e.exercise.load === 'cardio') return isFreshRun(a, e) ? withSets(a, index, (sets) => [...sets, { ...last, id: newId() }]) : a
  const id = newId()
  const next = withSets(a, index, (sets) => [...sets, { id, weight: last.weight, reps: last.reps, done: false }])
  if (a.adjustment?.exerciseId !== e.exercise.id) return next
  // 자동으로 바뀐 숫자를 되돌리면 더한 세트도 원래 숫자가 된다.
  const { before } = a.adjustment
  return { ...next, adjustment: { ...a.adjustment, before: [...before, { ...before.at(-1)!, id }] } }
}

/** 아직 안 한 세트이고, 재고 있지 않고, 하나뿐이 아닐 때 뺄 수 있다. */
export function canRemove(a: Active, setId: string): boolean {
  const at = find(a, setId)
  if (!at || a.timer?.setId === setId) return false
  const { exercise, sets } = a.exercises[at.exercise]
  return sets.length > 1 && !sets[at.set].done && (exercise.load !== 'cardio' || isFreshRun(a, a.exercises[at.exercise]))
}

export function removeSet(a: Active, setId: string): Active {
  if (!canRemove(a, setId)) return a
  const index = find(a, setId)!.exercise
  const next = withSets(a, index, (sets) => sets.filter((s) => s.id !== setId))
  if (!isFinished(next.exercises[index])) return next
  const unfinished = next.exercises.findIndex((e) => !isFinished(e))
  if (unfinished < 0) return skipRest(next)
  return index === a.current ? { ...next, current: unfinished } : next
}

/** 폰에서 뺀 세트를 워치가 이미 마쳤을 때 마친 세트로 되살린다. */
export function reviveSet(a: Active, exerciseId: string | undefined, set: SetNumbers & { id: string }, at: number): Active {
  const index = a.exercises.findIndex((e) => e.exercise.id === exerciseId && (e.exercise.load !== 'cardio' || a.kind === 'run'))
  if (index < 0) return a
  if (a.exercises[index].exercise.load === 'cardio') set = { ...set, reps: wholeMinutes(set.reps) }
  return withSets(a, index, (sets) => sets.toSpliced(sets.findLastIndex((s) => s.done) + 1, 0, { ...set, done: true, doneAt: at }))
}

/** 바꾼 값은 아래의 아직 하지 않은 세트에도 이어진다. `only`면 그 세트만 바꾼다. */
export function setNumbers(a: Active, setId: string, n: SetNumbers, only = false): Active {
  const at = find(a, setId)
  if (!at) return a
  const { exercise } = a.exercises[at.exercise]
  if (exercise.load === 'cardio') {
    const was = a.exercises[at.exercise].sets[at.set]
    const to = cardioNumbers(exercise, { ...was, ...given(n) })
    // 비어 있던 속도를 정하면 비어 있는 다른 구간에도 넣는다.
    const filled = beforeFields(exercise).filter((f) => was[f] == null && to[f] != null)
    return withSets(a, at.exercise, (sets) => sets.map((s) => (s.id === setId ? { ...s, ...to }
      : s.done ? s : { ...s, ...Object.fromEntries(filled.filter((f) => s[f] == null).map((f) => [f, to[f]])) })))
  }
  const to: SetNumbers = { weight: n.weight === null ? null : Math.max(0, n.weight), reps: Math.max(1, n.reps) }
  // 비어 있던 무게를 정하면 비어 있는 다른 세트에도 넣는다.
  const from = a.exercises[at.exercise].sets[at.set]
  const filling = from.weight === null
  const changed: Partial<SetNumbers> = { ...(to.weight !== from.weight && { weight: to.weight }), ...(to.reps !== from.reps && { reps: to.reps }) }
  return withSets(a, at.exercise, (sets) => sets.map((s, i) => {
    if (s.id === setId) return { ...s, ...to }
    if (s.done) return s
    if (i > at.set && !from.done && !only) return { ...s, ...changed }
    return filling && s.weight === null ? { ...s, weight: to.weight } : s
  }))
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

/** 없는 값이 있던 값을 지우지 않게 한다. */
const given = (n: SetNumbers) => Object.fromEntries(Object.entries(n).filter(([, value]) => value != null)) as SetNumbers

/** 다음 운동을 시작하면 묻고 있던 거리는 비워 둔다. */
function leaveDistance(a: Active): Active {
  return a.exercises.some(awaitsDistance)
    ? { ...a, exercises: a.exercises.map((e) => (awaitsDistance(e) ? { ...e, sets: e.sets.map((s) => ({ ...s, distance: null })) } : e)) } : a
}

/** 유산소를 시작하면 먼저 이만큼 센다. 버티는 운동은 바로 시작한다. */
export const READY = 3000
const isHold = (a: Active, setId: string) => a.exercises.some((e) => e.exercise.load === 'time' && e.sets.some((s) => s.id === setId))
const wholeSeconds = (seconds: number) => Math.max(1, Math.round(seconds))

/** 재기 시작하거나, 재고 있는 것의 끝나는 시각을 바꾼다. 한 번에 하나만 잰다. 시작하는 시각까지 당기면 취소한 것이다. `startsAt`은 세는 동안 바로 시작한 시각이다. */
export function setTimer(a: Active, setId: string, now: number, endsAt: number, startsAt = Infinity): Active {
  const at = find(a, setId)
  if (!at || !isTimed(a.exercises[at.exercise].exercise.load) || a.exercises[at.exercise].sets[at.set].done) return a
  if (a.timer && a.timer.setId !== setId) return a
  if (!a.timer && missingField(a.exercises[at.exercise], a.exercises[at.exercise].sets[at.set])) return a
  const hold = isHold(a, setId)
  // 폰에서 막 취소한 뒤에 워치의 `바로 시작`이 와도 다시 세지 않는다.
  const startedAt = Math.min(a.timer ? a.timer.startedAt : now + (hold ? 0 : READY), startsAt)
  if (endsAt <= startedAt) return a.timer ? withoutTimer(a) : a
  const seconds = (endsAt - startedAt) / 1000
  const next = withSets(leaveDistance(a), at.exercise, (sets) => sets.map((s) => (s.id === setId ? { ...s, reps: hold ? wholeSeconds(seconds) : wholeMinutes(seconds) } : s)))
  return { ...(a.timer ? next : { ...skipRest(next), current: at.exercise }), timer: { ...a.timer, setId, startedAt, endsAt } }
}

export function startTimer(a: Active, setId: string, now: number): Active {
  const set = a.exercises.flatMap((e) => e.sets).find((s) => s.id === setId)
  return set && !a.timer ? setTimer(a, setId, now, now + (isHold(a, setId) ? 0 : READY) + set.reps * 1000) : a
}

/** 세는 동안 누르면 바로 시작한다. 할 시간은 그대로다. */
export function beginNow(a: Active, now: number): Active {
  const { timer } = a
  return timer && now < timer.startedAt ? setTimer(a, timer.setId, now, timer.endsAt - timer.startedAt + now, now) : a
}

/** 세는 동안에만 취소한다. 그 뒤에는 `마치기`로 한 만큼 남긴다. */
export const cancelTimer = (a: Active, now: number): Active => (a.timer && now < a.timer.startedAt ? withoutTimer(a) : a)

const LONGEST = 99 * 60_000
export function changeTimer(a: Active, seconds: number, now: number): Active {
  const { timer } = a
  const at = timer?.pausedAt ?? now
  if (!timer || timer.endsAt <= at) return a
  // 유산소는 `마치기`로만 끝낸다. 남은 것보다 많이 줄이면 끝나 버리므로 그대로 둔다.
  if (!isHold(a, timer.setId) && timer.endsAt + seconds * 1000 <= at) return a
  const least = Math.max(at, timer.startedAt + 1000)
  return setTimer(a, timer.setId, now, Math.max(least, Math.min(timer.startedAt + LONGEST, timer.endsAt + seconds * 1000)))
}

/** 유산소만 멈춘다. 세는 동안은 취소하면 되고, 버티는 운동은 멈추지 않는다. */
export function pauseTimer(a: Active, now: number): Active {
  const { timer } = a
  if (!timer || timer.pausedAt !== undefined || now < timer.startedAt || now >= timer.endsAt || isHold(a, timer.setId)) return a
  return { ...a, timer: { ...timer, pausedAt: now } }
}

export function resumeTimer(a: Active, now: number): Active {
  if (a.timer?.pausedAt === undefined) return a
  const { pausedAt, ...timer } = a.timer
  const rested = Math.max(0, now - pausedAt)
  return { ...a, timer: { ...timer, startedAt: timer.startedAt + rested, endsAt: timer.endsAt + rested } }
}

/** 이만큼 지나기 전에 또 바꾸면 이어서 고치는 것으로 본다. */
const SETTLING = 10

/** 시작한 때부터 센 시간으로 끝나는 시각을 바꾼다. 이미 한 것보다 짧으면 한 시간 다음의 분으로 맞춘다. */
function changeMinutes(next: Active, before: Active, setId: string, now: number): Active {
  const [was, set] = [before, next].map((x) => x.exercises.flatMap((e) => e.sets).find((s) => s.id === setId))
  const { timer } = next
  if (!timer || timer.setId !== setId || !set || set.reps === was?.reps) return next
  const least = (Math.floor(((timer.pausedAt ?? now) - timer.startedAt) / 60_000) + 1) * 60_000
  return setTimer(next, setId, now, timer.startedAt + Math.min(LONGEST, Math.max(least, set.reps * 1000)))
}

/** 유산소의 숫자를 바꾼다. 하는 중이면 바꾸기 전에 한 시간과 값을 남기고, 끝나는 시각도 맞춘다. */
export function changeGoing(a: Active, setId: string, n: SetNumbers, now: number): Active {
  const next = changeMinutes(setNumbers(a, setId, n), a, setId, now)
  const [was, set] = [a, next].map((x) => x.exercises.flatMap((e) => e.sets).find((s) => s.id === setId))
  if (!was || !set || a.timer?.setId !== setId || (was.incline === set.incline && was.speed === set.speed)) return next
  let legs = was.legs ?? []
  const spent = Math.floor(((a.timer.pausedAt ?? now) - a.timer.startedAt) / 1000) - legs.reduce((sum, leg) => sum + leg.seconds, 0)
  if (spent >= SETTLING) legs = [...legs, { seconds: spent, ...(was.incline != null && { incline: was.incline }), ...(was.speed != null && { speed: was.speed }) }]
  const before = legs.at(-1)
  // 앞의 값으로 되돌렸으면 바꾸지 않은 것이다.
  if (before && (before.incline ?? null) === (set.incline ?? null) && (before.speed ?? null) === (set.speed ?? null)) legs = legs.slice(0, -1)
  return withSets(next, find(next, setId)!.exercise, (sets) => sets.map((s) => (s.id === setId ? { ...s, legs: legs.length ? legs : undefined } : s)))
}

/** 구간이 바뀌고 이보다 빨리 마치면 그 구간은 하지 않은 것이다. */
const BARELY = 30_000

/** 유산소를 마친 것으로 적는다. 시간이 다 된 구간이면 세지 않고 다음 구간을 잇고, 직접 마쳤으면 남은 구간을 뺀다. 거리를 묻는 운동이면 답할 때까지 그 자리에 있는다. */
export function doneCardio(a: Active, setId: string, reps: number, at: number): Active {
  const place = find(a, setId)
  if (!place || a.exercises[place.exercise].exercise.load !== 'cardio' || a.exercises[place.exercise].sets[place.set].done) return a
  const { sets } = a.exercises[place.exercise]
  const timer = a.timer?.setId === setId ? a.timer : undefined
  let next = withSets(a, place.exercise, (all) => all.map((s) => (s.id === setId ? { ...s, reps: wholeMinutes(reps), done: true, doneAt: at } : s)))
  if (timer && at >= timer.endsAt) {
    const following = sets.find((s) => !s.done && s.id !== setId)
    if (following) return { ...next, timer: { setId: following.id, startedAt: timer.endsAt, endsAt: timer.endsAt + following.reps * 1000 } }
    if (a.kind) next = { ...next, overAt: at }
  } else if (timer) {
    const barely = at - timer.startedAt < BARELY && sets.some((s) => s.done)
    const dropped = sets.filter((s) => !s.done && (barely || s.id !== setId))
    if (dropped.length) next = { ...withSets(next, place.exercise, (all) => all.filter((s) => !dropped.some((d) => d.id === s.id))), dropped }
  }
  if (timer) next = withoutTimer(next)
  return place.exercise === a.current && !asksDistance(a.exercises[place.exercise].exercise) ? onward(next) : next
}

function withoutTimer(a: Active): Active {
  const { timer: _, ...next } = a
  return next
}

/** 끝내지 않은 첫 운동으로 간다. 모두 끝냈으면 그대로 있는다. */
export function onward(a: Active): Active {
  const unfinished = a.exercises.findIndex((e) => !isFinished(e))
  return unfinished < 0 ? skipRest(a) : { ...a, current: unfinished }
}

/** 버틴 만큼 적고 다른 세트처럼 쉰다. 그 사이 다른 운동으로 옮겼으면 적기만 한다. */
export function doneSet(a: Active, setId: string, n: SetNumbers, now: number): Active {
  const at = find(a, setId)
  if (!at || a.exercises[at.exercise].sets[at.set].done) return a
  const { exercise: index, set } = at
  const from = a.exercises[index].sets[set]
  const next = n.weight === from.weight && n.reps === from.reps ? a : setNumbers(a, setId, n, true)
  const here = index === a.current || isFinished(a.exercises[a.current])
  return here && nextSet(a.exercises[index]) === set ? completeSet({ ...next, current: index }, setId, now) : markDone(next, setId, now)
}

/** 재고 있는 세트 하나를 끝낸다. 끝나는 시각이 지났거나 멈춰 있으면 그때 끝난 것이다. */
function endTimer(a: Active, now: number): Active {
  const { timer } = a
  if (!timer) return a
  const at = timer.pausedAt ?? Math.min(now, timer.endsAt)
  const seconds = (at - timer.startedAt) / 1000
  // 막 바뀐 구간이면 앞의 구간까지 하고 마친 것이다.
  if (seconds < 0 || (seconds === 0 && !a.exercises[find(a, timer.setId)!.exercise].sets.some((s) => s.done))) return withoutTimer(a)
  return !isHold(a, timer.setId) ? doneCardio(a, timer.setId, seconds, at) : doneSet(a, timer.setId, { weight: null, reps: wholeSeconds(seconds) }, at)
}

/** 시간이 다 된 것을 적는다. 오래 꺼져 있었으면 지나간 구간을 모두 적고 지금 시각의 구간을 잇는다. */
export function settleTimer(a: Active, now: number): Active {
  while (a.timer && a.timer.pausedAt === undefined && a.timer.endsAt <= now) {
    const next = endTimer(a, now)
    if (next === a) break
    a = next
  }
  return a
}

/** 지금까지 한 시간만큼 저장하고 마친다. */
export function finishTimer(a: Active, now: number): Active {
  const next = settleTimer(a, now)
  return next.timer ? endTimer(next, now) : next
}

/** 러닝이나 따로 하는 유산소가 저절로 끝나는 시각. 거리를 묻고 있으면 답한 뒤에 끝난다. */
export const endsBy = (a: Active): number | undefined => (a.exercises.every((e) => isFinished(e) && !awaitsDistance(e)) ? a.overAt : undefined)

export function setDistance(a: Active, setId: string, distance: number | null): Active {
  const at = find(a, setId)
  if (!at) return a
  return onward(withSets(a, at.exercise, (sets) => sets.map((s) => (s.id === setId ? { ...s, distance } : s))))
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

/** 첫 세트를 한 순서. 시간을 재는 운동은 끝낸 시각이 적혀 있어 한 시간만큼 앞으로 본다. */
function inOrderDone(list: ActiveExercise[]): ActiveExercise[] {
  const began = ({ exercise, sets }: ActiveExercise) => Math.min(...sets.map((s) => (s.done && s.doneAt !== undefined ? s.doneAt - (isTimed(exercise.load) ? s.reps * 1000 : 0) : Infinity)))
  return list.map((e) => ({ e, at: began(e) })).sort((x, y) => (x.at === y.at ? 0 : x.at - y.at)).map(({ e }) => e)
}

export function finish(started: Active, now: Date): RecordFile | null {
  const a = finishTimer(started, now.getTime())
  const exercises = inOrderDone(a.exercises).flatMap(({ exercise, sets, note }): DoneExercise[] => {
    const done = sets.filter((s) => s.done).map(({ id, name, weight, reps, incline, speed, distance, legs }) => ({
      id, ...(name && { name }), weight, reps, ...(incline != null && { incline }), ...(speed != null && { speed }), ...(distance != null && { distance }), ...(legs && { legs }),
    }))
    return done.length ? [{ exerciseId: exercise.id, name: exercise.name, load: exercise.load, sets: done, ...(note ? { note } : {}) }] : []
  })
  if (exercises.length === 0 && a.memos.length === 0) return null
  const last = Math.max(...a.exercises.flatMap((e) => e.sets.map((s) => s.doneAt ?? 0)), Date.parse(a.startedAt))
  const endedAt = now.getTime() - last > FORGOTTEN ? new Date(last) : now
  return {
    id: a.id, ...(a.kind ? { kind: a.kind } : { kind: 'routine' as const, routineId: a.routineId, routineName: a.routineName }), date: a.date,
    startedAt: a.startedAt, endedAt: endedAt.toISOString(), gym: a.gym, exercises, memos: a.memos,
    ...(a.planned ? { planned: a.planned } : {}),
    ...(a.watchEvents ? { watchEvents: a.watchEvents } : {}),
  }
}
