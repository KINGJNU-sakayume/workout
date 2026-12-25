// 읽은 파일이 쓸 수 있는 모양인지 본다. 화면이 바로 읽는 것만 확인한다.
import type { AppState, RecordFile } from './domain/types.ts'
import type { Active } from './domain/workout.ts'

type Loose = Record<string, unknown>
const isObject = (v: unknown): v is Loose => typeof v === 'object' && v !== null && !Array.isArray(v)
const isList = (v: unknown, each: (item: Loose) => boolean) => Array.isArray(v) && v.every((item) => isObject(item) && each(item))
const isDate = (v: unknown) => typeof v === 'string' && !Number.isNaN(Date.parse(v))
const hasId = (v: Loose) => typeof v.id === 'string'

export function isState(v: unknown): v is AppState {
  if (!isObject(v) || !isObject(v.schedule)) return false
  const { mode, slots, weekly, overrides, countedRecordIds } = v.schedule
  return isList(v.exercises, hasId) && isList(v.routines, (r) => hasId(r) && isList(r.items, (i) => typeof i.exerciseId === 'string'))
    && isList(v.plans, (p) => hasId(p) && isList(p.exercises, (e) => Array.isArray(e.sets))) && Array.isArray(v.usedPlanIds)
    && (v.runPlans === undefined || isList(v.runPlans, (p) => hasId(p) && Array.isArray(p.sets)))
    && (v.runSections === undefined || isList(v.runSections, (s) => hasId(s) && typeof s.reps === 'number')) && (v.soloNumbers === undefined || isObject(v.soloNumbers))
    && (mode === 'cycle' || mode === 'weekly') && isList(slots, (s) => hasId(s) && isObject(s.activity)) && isList(weekly, (p) => typeof p.kind === 'string')
    && isObject(overrides) && Array.isArray(countedRecordIds)
}

export function isRecord(v: unknown): v is RecordFile {
  return isObject(v) && hasId(v) && (v.kind === 'run' || v.kind === 'routine' || v.kind === 'cardio') && isDate(v.date) && isDate(v.startedAt) && isDate(v.endedAt)
    && isList(v.exercises, (e) => isList(e.sets, () => true)) && isList(v.memos, hasId)
}

export function isActive(v: unknown): v is Active {
  return isObject(v) && hasId(v) && isDate(v.date) && isDate(v.startedAt) && isList(v.memos, hasId)
    && isList(v.exercises, (e) => isObject(e.exercise) && isList(e.sets, hasId) && (e.sets as unknown[]).length > 0)
    && isObject((v.exercises as unknown[])[v.current as number])
}
