import type { Schedule } from '../../../../packages/schedule/src/schedule.ts'

/** 도와주는 무게(assist)는 숫자가 클수록 쉽다. 화면에는 표시하지 않는다. */
export type Load = 'weight' | 'assist' | 'bodyweight'
export type Exercise = { id: string; name: string; part: string; load: Load; step: number; video?: string }
export type RoutineItem = { exerciseId: string; sets: number; reps: number; weight: number | null; rest: number }
export type Routine = { id: string; name: string; items: RoutineItem[] }

export type SetNumbers = { weight: number | null; reps: number }
/** `set`번째 세트에서 `below`회 미만이면 남은 세트를 이 무게와 횟수로 바꾼다. */
export type Rule = { set: number; below: number; weight: number; reps: number }
export type PlanExercise = { exerciseId: string; sets: SetNumbers[]; rest?: number; rule?: Rule; note?: string }
export type Plan = {
  id: string
  routineId: string
  date?: string
  approvedAt: string
  /** 승인할 때 루틴에 있던 운동. 나중에 뺀 운동과 계획에만 있는 운동을 가린다. */
  routineExerciseIds: string[]
  exercises: PlanExercise[]
}

export type Memo = { id: string; exerciseId: string; afterSet: number; weight: number | null; reps: number | null; text: string }
export type DoneExercise = { exerciseId: string; name: string; load: Load; sets: (SetNumbers & { id: string })[]; note?: string }
/** 이름을 함께 담아, 루틴을 고치거나 지워도 지난 기록은 바뀌지 않는다. */
export type RecordFile = {
  id: string
  kind: 'routine' | 'run'
  routineId?: string
  routineName?: string
  date: string
  startedAt: string
  endedAt: string
  gym: string
  exercises: DoneExercise[]
  memos: Memo[]
}

export type AppState = {
  exercises: Exercise[]
  routines: Routine[]
  schedule: Schedule
  plans: Plan[]
  usedPlanIds: string[]
  gym: string
}
