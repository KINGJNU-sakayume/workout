import { cardioNumbers, cardioText } from './cardio.ts'
import { unitOf, weightless, type AppState, type Exercise, type Plan, type RecordFile, type Rule, type RunPlan, type SetNumbers } from './types.ts'

export type TodayExercise = { exercise: Exercise; sets: SetNumbers[]; rest: number; rule?: Rule; note?: string }

/** 마지막에 승인한 계획 하나만 본다. 그것을 이미 썼으면 옛 계획으로 돌아가지 않는다. */
export function currentPlan(state: AppState, routineId: string, today: string): Plan | undefined {
  const latest = state.plans
    .filter((plan) => plan.routineId === routineId && (plan.date ?? today) <= today)
    .sort((a, b) => Date.parse(b.approvedAt) - Date.parse(a.approvedAt))[0]
  return latest && !state.usedPlanIds.includes(latest.id) ? latest : undefined
}

/** 마지막에 승인한 러닝 목표. 이미 썼으면 옛 목표로 돌아가지 않는다. */
export function currentGoal(state: AppState): RunPlan | undefined {
  const latest = [...state.runPlans ?? []].sort((a, b) => Date.parse(b.approvedAt) - Date.parse(a.approvedAt))[0]
  return latest && !state.usedPlanIds.includes(latest.id) ? latest : undefined
}

/** 어느 루틴에서 했든 그 운동을 가장 최근에 한 숫자. 유산소는 `kind`가 같은 기록에서만 찾아, 오전에 따로 한 60분이 근력운동 끝의 20분을 바꾸지 않는다. */
export function lastSets(records: RecordFile[], exerciseId: string, kind?: RecordFile['kind']): SetNumbers[] | undefined {
  let latest: { at: number; sets: SetNumbers[] } | undefined
  for (const record of records) {
    if (kind && record.kind !== kind) continue
    const sets = record.exercises.find((e) => e.exerciseId === exerciseId)?.sets
    const at = Date.parse(record.startedAt)
    if (sets?.length && (!latest || at > latest.at)) latest = { at, sets: sets.map(({ name, weight, reps, incline, speed, distance }) => ({
      ...(name && { name }), weight, reps, ...(incline != null && { incline }), ...(speed != null && { speed }), ...(distance != null && { distance }),
    })) }
  }
  return latest?.sets
}

/** 숫자는 아직 쓰지 않은 계획, 지난번에 한 숫자, 루틴의 기본 숫자 순서로 고른다. */
export function todayExercises(
  state: AppState, routineId: string, records: RecordFile[], today: string,
): { planId?: string; list: TodayExercise[] } {
  const items = state.routines.find((routine) => routine.id === routineId)?.items ?? []
  const plan = currentPlan(state, routineId, today)
  const byId = new Map(state.exercises.map((exercise) => [exercise.id, exercise]))
  const list: TodayExercise[] = []

  for (const item of items) {
    const exercise = byId.get(item.exerciseId)
    if (!exercise) continue
    const planned = plan?.exercises.find((e) => e.exerciseId === item.exerciseId)
    const last = lastSets(records, item.exerciseId, exercise.load === 'cardio' ? 'routine' : undefined)
    if (exercise.load === 'cardio') {
      const { weight, reps, incline, speed } = item
      list.push({ exercise, sets: [cardioNumbers(exercise, planned?.sets[0] ?? last?.[0] ?? { weight, reps, incline, speed })], rest: 0, note: planned?.note })
      continue
    }
    const numbers = planned?.sets ?? Array.from({ length: item.sets }, (_, i) =>
      last?.[Math.min(i, last.length - 1)] ?? { weight: item.weight, reps: item.reps })
    // 무게가 있던 운동을 맨몸으로 바꿨을 수 있다.
    const sets = weightless(exercise.load) ? numbers.map(({ reps }) => ({ weight: null, reps })) : numbers
    list.push({ exercise, sets, rest: planned?.rest ?? item.rest, rule: planned?.rule, note: planned?.note })
  }
  for (const planned of plan?.exercises ?? []) {
    const exercise = byId.get(planned.exerciseId)
    const known = plan!.routineExerciseIds.includes(planned.exerciseId) || items.some((i) => i.exerciseId === planned.exerciseId)
    if (!exercise || known) continue
    if (exercise.load === 'cardio') list.push({ exercise, sets: [cardioNumbers(exercise, planned.sets[0])], rest: 0, note: planned.note })
    else list.push({ exercise, sets: planned.sets, rest: planned.rest ?? 90, rule: planned.rule, note: planned.note })
  }
  return { planId: plan?.id, list }
}

export function describe({ exercise, sets }: TodayExercise): string {
  if (exercise.load === 'cardio') return cardioText(sets[0])
  const { weight, reps } = sets[0]
  const count = `${reps}${unitOf(exercise.load)} ${sets.length}세트`
  return weight === null || weightless(exercise.load) ? count : `${weight} kg, ${count}`
}
