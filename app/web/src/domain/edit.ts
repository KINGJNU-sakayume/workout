// 루틴, 순서, 운동을 고치는 규칙. 받은 상태는 그대로 두고 새 상태를 돌려준다.
import { addSlot, deleteRoutine, type DayPlan } from '../../../../packages/schedule/src/schedule.ts'
import { CARDIO_PART, cardioNumbers } from './cardio.ts'
import { currentPlan, lastSets } from './numbers.ts'
import { planName } from './today.ts'
import type { AppState, Exercise, RecordFile, RoutineItem } from './types.ts'
import type { Active } from './workout.ts'

/** 운동의 부위. 루틴의 이름과는 상관없다. */
export const PARTS = ['가슴', '등', '어깨', '팔', '하체', '복근']
/** 운동을 고르는 화면의 부위. 유산소는 다른 운동의 부위로 고를 수 없다. */
export const SHELVES = [...PARTS, CARDIO_PART]
export const DAYS = ['월', '화', '수', '목', '금', '토', '일']
const STEPS = [1, 2, 2.5, 5, 10, 20]

function withItems(state: AppState, routineId: string, change: (items: RoutineItem[]) => RoutineItem[]): AppState {
  return { ...state, routines: state.routines.map((r) => (r.id === routineId ? { ...r, items: change(r.items) } : r)) }
}

/** 지난번에 한 숫자, 없으면 10회 3세트. 무게는 첫 세트에서 정한다. */
function newItem(state: AppState, records: RecordFile[], exerciseId: string): RoutineItem {
  const exercise = state.exercises.find((e) => e.id === exerciseId)
  const last = lastSets(records, exerciseId, exercise?.load === 'cardio' ? 'routine' : undefined)
  if (exercise?.load === 'cardio') return { exerciseId, sets: 1, rest: 0, ...cardioNumbers(exercise, last?.[0]) }
  return { exerciseId, sets: last?.length ?? 3, reps: last?.[0].reps ?? 10, weight: last?.[0].weight ?? null, rest: 90 }
}

export function addRoutine(
  state: AppState, records: RecordFile[], { id, name, exerciseIds, slotId }: { id: string; name: string; exerciseIds: string[]; slotId: string },
): AppState {
  return {
    ...state,
    routines: [...state.routines, { id, name: name.trim(), items: exerciseIds.map((e) => newItem(state, records, e)) }],
    schedule: addSlot(state.schedule, { id: slotId, activity: { kind: 'routine', routineId: id } }),
  }
}

export function renameRoutine(state: AppState, routineId: string, name: string): AppState {
  return { ...state, routines: state.routines.map((r) => (r.id === routineId ? { ...r, name: name.trim() } : r)) }
}

/** 지난 기록과 운동은 남는다. */
export function removeRoutine(state: AppState, routineId: string): AppState {
  return { ...state, routines: state.routines.filter((r) => r.id !== routineId), schedule: deleteRoutine(state.schedule, routineId) }
}

export function addExercises(state: AppState, records: RecordFile[], routineId: string, exerciseIds: string[]): AppState {
  return withItems(state, routineId, (items) => [
    ...items, ...exerciseIds.filter((id) => !items.some((i) => i.exerciseId === id)).map((id) => newItem(state, records, id)),
  ])
}

export function removeItem(state: AppState, routineId: string, exerciseId: string): AppState {
  return withItems(state, routineId, (items) => items.filter((i) => i.exerciseId !== exerciseId))
}

export function restoreItem(state: AppState, routineId: string, item: RoutineItem, index: number): AppState {
  return withItems(state, routineId, (items) => (items.some((i) => i.exerciseId === item.exerciseId) ? items : items.toSpliced(index, 0, item)))
}

export function moveItem(state: AppState, routineId: string, exerciseId: string, toIndex: number): AppState {
  return withItems(state, routineId, (items) => {
    const moved = items.filter((i) => i.exerciseId === exerciseId)
    return items.filter((i) => i.exerciseId !== exerciseId).toSpliced(toIndex, 0, ...moved)
  })
}

/** 운동 중에 세트를 더하거나 뺀 운동은 다음번에도 그 수로 한다. 시작할 때의 수는 `planned`에 있다. 운동 중에 받은 새 계획이 정한 운동은 그 계획을 따른다. */
export function keepSetCounts(state: AppState, { routineId, planId, date, exercises, planned }: Active): AppState {
  const latest = currentPlan(state, routineId, date)
  const received = latest?.id === planId ? undefined : latest
  return exercises.reduce((next, { exercise, sets }) => {
    if (received?.exercises.some((e) => e.exerciseId === exercise.id)) return next
    const before = planned?.find((p) => p.exerciseId === exercise.id)
    return before && before.sets.length !== sets.length ? setItem(next, routineId, exercise.id, { sets: sets.length }) : next
  }, state)
}

/** 0kg은 빈 무게와 구분되지 않으므로 그 아래로는 내리지 않는다. */
export function setItem(state: AppState, routineId: string, exerciseId: string, to: Partial<Omit<RoutineItem, 'exerciseId'>>): AppState {
  const exercise = state.exercises.find((e) => e.id === exerciseId)
  return withItems(state, routineId, (items) => items.map((i) => {
    if (i.exerciseId !== exerciseId) return i
    const next = { ...i, ...to }
    if (exercise?.load === 'cardio') return { exerciseId, sets: 1, rest: 0, ...cardioNumbers(exercise, next) }
    return {
      ...next, sets: Math.max(1, next.sets), reps: Math.max(1, next.reps), rest: Math.max(10, next.rest),
      weight: next.weight !== null && next.weight <= 0 ? i.weight : next.weight,
    }
  }))
}

export function setWeekday(state: AppState, day: number, plan: DayPlan): AppState {
  return { ...state, schedule: { ...state.schedule, weekly: state.schedule.weekly.with(day, plan) } }
}

export function orderText(state: AppState): string {
  const { mode, slots, weekly } = state.schedule
  return mode === 'cycle' ? slots.map((s) => planName(state, s.activity)).join(' → ')
    : weekly.map((plan, i) => `${DAYS[i]} ${planName(state, plan)}`).join(', ')
}

export function putExercise(state: AppState, exercise: Exercise): AppState {
  const known = state.exercises.some((e) => e.id === exercise.id)
  return { ...state, exercises: known ? state.exercises.map((e) => (e.id === exercise.id ? exercise : e)) : [...state.exercises, exercise] }
}

/** 이 운동들에 가장 많은 부위. 없으면 첫 부위. */
export function firstPart(state: AppState, exerciseIds: string[]): string {
  const count = (part: string) => state.exercises.filter((e) => e.part === part && exerciseIds.includes(e.id)).length
  return SHELVES.reduce((best, part) => (count(part) > count(best) ? part : best))
}

export function changeStep(step: number, by: 1 | -1): number {
  return (by > 0 ? STEPS.find((s) => s > step) : STEPS.findLast((s) => s < step)) ?? step
}
