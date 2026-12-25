// 원진이 카드에서 승인한 계획을 루틴에 넣는 규칙. 형식은 docs/superpowers/specs/2026-12-23-life-hub-design.md에 있다.
import { cardioNumbers, wholeMinutes } from './cardio.ts'
import type { AppState, Exercise, Load, Plan, PlanExercise, RoutineItem, Rule, SetNumbers } from './types.ts'
import { weightless } from './types.ts'

export type HubSet = { weight: number | null; reps: number; incline?: number; speed?: number }
type HubExercise = {
  exercise_id: string; name: string; load: Load; sets: HubSet[]; rest: number
  rule?: Rule; note?: string; /** 앱에 없던 운동. */ new?: { part: string; step: number }
}
type HubPayload = { routine_id: string; routine_name: string; before: HubExercise[]; exercises: HubExercise[] }
/** 아직 모양을 확인하지 않은 승인된 제안. */
export type Approved = { key: string; /** 없으면 루틴의 계획이다. */ type?: string; approvedAt: string; payload: unknown }
type HubSection = { name: string; seconds: number; speed: number; incline?: number }
type HubRun = { sections: HubSection[]; note?: string }
/** applied: 루틴이나 러닝 목표에 있다(이미 있던 것도). gone: 루틴이 지워졌다. invalid: 쓸 수 없는 모양이다. */
export type Applied = { key: string; planId: string; result: 'applied' | 'gone' | 'invalid' }

type Loose = Record<string, unknown>
const isObject = (v: unknown): v is Loose => typeof v === 'object' && v !== null && !Array.isArray(v)
const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== ''
const isNumber = (v: unknown, min: number) => typeof v === 'number' && Number.isFinite(v) && v >= min
const isCount = (v: unknown) => Number.isInteger(v) && (v as number) >= 1
const missing = (v: unknown) => v === undefined || v === null
const LOADS: unknown[] = ['weight', 'assist', 'bodyweight', 'time', 'cardio'] satisfies Load[]

const isSet = (v: unknown) => isObject(v) && isCount(v.reps) && (v.weight === null || (isNumber(v.weight, 0) && v.weight !== 0))
  && (missing(v.incline) || isNumber(v.incline, 0)) && (missing(v.speed) || isNumber(v.speed, 0))
const isRule = (v: unknown) => isObject(v) && isCount(v.set) && isCount(v.below) && isCount(v.reps) && isNumber(v.weight, 0)
const isExercise = (v: unknown) => isObject(v) && isText(v.exercise_id) && isText(v.name) && LOADS.includes(v.load) && isNumber(v.rest, 0)
  && Array.isArray(v.sets) && v.sets.length > 0 && v.sets.every(isSet) && (missing(v.rule) || isRule(v.rule)) && (missing(v.note) || typeof v.note === 'string')
  && (missing(v.new) || (isObject(v.new) && isText(v.new.part) && isNumber(v.new.step, 0) && v.new.step !== 0))
function isPayload(v: unknown): v is HubPayload {
  if (!isObject(v) || !isText(v.routine_id) || !Array.isArray(v.before) || !v.before.every((e) => isObject(e) && isText(e.exercise_id))) return false
  if (!Array.isArray(v.exercises) || v.exercises.length === 0 || !v.exercises.every(isExercise)) return false
  return new Set(v.exercises.map((e: HubExercise) => e.exercise_id)).size === v.exercises.length
}
const isSection = (v: unknown) => isObject(v) && isText(v.name) && Number.isInteger(v.seconds) && isNumber(v.seconds, 60) && isNumber(v.speed, 0.1) && (missing(v.incline) || isNumber(v.incline, 0))
const isRun = (v: unknown): v is HubRun => isObject(v) && Array.isArray(v.sections) && v.sections.length > 0 && v.sections.every(isSection) && (missing(v.note) || typeof v.note === 'string')

/** 카드에서 고쳤으면 고친 것을 쓴다. */
export function readApproved(body: unknown): Approved[] {
  if (!isObject(body) || !Array.isArray(body.candidates)) return []
  return body.candidates.filter(isObject).map((c) => {
    const chosen = c.final_candidate ?? c.candidate
    const { candidate } = c
    return { key: String(c.key), ...(isObject(candidate) && isText(candidate.candidate_type) && { type: candidate.candidate_type }), approvedAt: String(c.approved_at), payload: isObject(chosen) ? chosen.payload : null }
  })
}

/** Life Hub의 제안 종류. 없던 때의 것은 모두 `workout_plan`이다. */
export const RUN_PLAN = 'run_plan'
const planId = (key: string) => `lh-${key.slice(key.indexOf(':') + 1).replace(/[^A-Za-z0-9_-]/g, '-')}`
const plain = (name: string) => name.normalize('NFC').replace(/\s+/g, '').toLowerCase()

/** 받은 상태는 그대로 두고 새 상태를 돌려준다. 바뀐 것이 없으면 같은 상태다. */
export function applyPlans(state: AppState, approved: Approved[]): { state: AppState; results: Applied[] } {
  const results: Applied[] = []
  /** 함께 받은 앞 계획이 뺀 운동. 앱에서 직접 뺀 것이 아니므로 뒤 계획이 다시 넣을 수 있다. */
  const removed = new Set<string>()
  for (const one of [...approved].sort((a, b) => Date.parse(a.approvedAt) - Date.parse(b.approvedAt))) {
    const id = planId(one.key)
    const answer = (result: Applied['result']) => { results.push({ key: one.key, planId: id, result }) }
    if (one.type !== undefined && one.type !== RUN_PLAN && one.type !== 'workout_plan') { answer('invalid'); continue }
    if (state.plans.some((p) => p.id === id) || state.runPlans?.some((p) => p.id === id)) { answer('applied'); continue }
    if (one.type === RUN_PLAN) {
      const next = applyRun(state, one, id)
      if (next) state = next
      answer(next ? 'applied' : 'invalid')
      continue
    }
    if (!isPayload(one.payload) || Number.isNaN(Date.parse(one.approvedAt))) { answer('invalid'); continue }
    if (!state.routines.some((r) => r.id === (one.payload as HubPayload).routine_id)) { answer('gone'); continue }
    const next = apply(state, one.payload, id, one.approvedAt, removed)
    if (next) state = next
    answer(next ? 'applied' : 'invalid')
  }
  return { state, results }
}

function applyRun(state: AppState, { payload, approvedAt }: Approved, id: string): AppState | undefined {
  if (!isRun(payload) || Number.isNaN(Date.parse(approvedAt))) return
  const sets = payload.sections.map(({ name, seconds, speed, incline }): SetNumbers => ({ name: name.trim(), weight: null, reps: wholeMinutes(seconds), speed, ...(incline != null && { incline }) }))
  return { ...state, runPlans: [...state.runPlans ?? [], { id, approvedAt, sets, ...(payload.note?.trim() && { note: payload.note.trim() }) }] }
}

function apply(state: AppState, payload: HubPayload, id: string, approvedAt: string, removed: Set<string>): AppState | undefined {
  const { items } = state.routines.find((r) => r.id === payload.routine_id)!
  const had = new Set(payload.before.map((e) => e.exercise_id))
  const has = new Set(items.map((i) => i.exerciseId))
  const mark = (exerciseId: string) => `${payload.routine_id} ${exerciseId}`
  let { exercises } = state
  const nextItems: RoutineItem[] = []
  const planned: PlanExercise[] = []

  for (const e of payload.exercises) {
    let exercise = exercises.find((x) => x.id === e.exercise_id)
    if (!exercise && e.new) {
      exercise = exercises.find((x) => plain(x.name) === plain(e.name))
      if (!exercise) {
        exercise = { id: e.exercise_id, name: e.name, part: e.new.part, load: e.load, step: e.new.step }
        exercises = [...exercises, exercise]
      }
    }
    if (!exercise || nextItems.some((i) => i.exerciseId === exercise.id)) continue
    if (had.has(exercise.id) && !has.has(exercise.id) && !removed.has(mark(exercise.id))) continue
    if (exercise.load !== e.load) {
      // 초를 횟수로 읽으면 안 된다. 앱에서 바꾼 것을 따른다.
      nextItems.push(...items.filter((i) => i.exerciseId === exercise.id))
      continue
    }
    const { sets, item } = numbersOf(exercise, e)
    nextItems.push(item)
    planned.push({ exerciseId: exercise.id, sets, rest: item.rest, ...(e.rule && { rule: e.rule }), ...(e.note && { note: e.note }) })
  }
  if (planned.length === 0) return undefined

  const kept = new Set(nextItems.map((i) => i.exerciseId))
  for (const item of items) {
    if (kept.has(item.exerciseId)) continue
    if (had.has(item.exerciseId)) removed.add(mark(item.exerciseId))
    else nextItems.push(item) // 제안한 뒤에 앱에서 넣었다
  }
  const plan: Plan = { id, routineId: payload.routine_id, approvedAt, routineExerciseIds: nextItems.map((i) => i.exerciseId), exercises: planned }
  return {
    ...state, exercises, plans: [...state.plans, plan],
    routines: state.routines.map((r) => (r.id === payload.routine_id ? { ...r, items: nextItems } : r)),
  }
}

function numbersOf(exercise: Exercise, e: HubExercise): { sets: SetNumbers[]; item: RoutineItem } {
  if (exercise.load === 'cardio') {
    const numbers = cardioNumbers(exercise, e.sets[0])
    return { sets: [numbers], item: { exerciseId: exercise.id, sets: 1, rest: 0, ...numbers } }
  }
  const sets = e.sets.map(({ weight, reps }) => ({ weight: weightless(exercise.load) ? null : weight, reps }))
  return { sets, item: { exerciseId: exercise.id, sets: sets.length, ...sets[0], rest: Math.max(10, e.rest) } }
}
