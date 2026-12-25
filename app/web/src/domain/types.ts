import type { Schedule } from '../../../../packages/schedule/src/schedule.ts'

/** 도와주는 무게(assist)는 숫자가 클수록 쉽다. 화면에는 표시하지 않는다. */
export type Load = 'weight' | 'assist' | 'bodyweight' | 'time' | 'cardio'
/** 무게 칸이 없는 운동. 시간으로 하는 운동과 유산소는 횟수 자리에 초를 담는다. */
export const weightless = (load: Load) => load === 'bodyweight' || load === 'time' || load === 'cardio'
/** 시간을 재며 하는 운동. */
export const isTimed = (load: Load) => load === 'time' || load === 'cardio'
export const unitOf = (load: Load) => (load === 'time' ? '초' : '회')
/** 유산소가 시간 말고 더 쓰는 값. 거리는 끝난 뒤에 적는다. */
export type CardioField = 'incline' | 'speed' | 'distance'
export type Exercise = {
  id: string; name: string; part: string; load: Load; step: number; video?: string
  /** 유산소에만 있다. */
  fields?: CardioField[]
  /** 처음 시간과, 빈 값에서 −, +를 누를 때 시작하는 값. */
  start?: { reps: number; incline?: number; speed?: number }
}
export type RoutineItem = { exerciseId: string; sets: number; reps: number; weight: number | null; rest: number; incline?: number | null; speed?: number | null }
export type Routine = { id: string; name: string; items: RoutineItem[] }

/** 경사(%), 속도(km/h), 거리(km)는 유산소에만 있다. 거리가 null이면 적지 않고 건너뛴 것이다. */
export type SetNumbers = {
  /** 구간 러닝의 구간 이름. 걷기, 달리기. */
  name?: string
  weight: number | null; reps: number; incline?: number | null; speed?: number | null; distance?: number | null
  /** 하는 중에 경사나 속도를 바꾼 유산소에만 있다. 바꾸기 전에 한 것들이고, 마지막 값은 `incline`과 `speed`다. */
  legs?: Leg[]
}
export type Leg = { seconds: number; incline?: number; speed?: number }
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

/** 승인한 러닝 목표. 구간 하나가 세트 하나다. 다음 러닝에 한 번 쓴다. */
export type RunPlan = { id: string; approvedAt: string; sets: SetNumbers[]; note?: string }

/** 이름은 메모를 쓸 때의 것이다. 세트를 하나도 안 한 운동에도 쓸 수 있다. */
export type Memo = { id: string; exerciseId: string; name: string; afterSet: number; weight: number | null; reps: number | null; text: string }
/** 야외 러닝을 만들 때 쓸 자리. 아직 적지도 보여주지도 않는다. 세트의 `distance`는 직접 적은 거리고, `km`는 기기가 잰 거리다. 경로는 건강 앱에만 둔다. */
export type Measured = { place?: 'indoor' | 'outdoor'; km?: number; device?: 'watch' | 'phone' }
/** `measured`가 없거나 장소가 없으면 실내에서 한 것이다. */
export type DoneExercise = { exerciseId: string; name: string; load: Load; sets: (SetNumbers & { id: string })[]; note?: string; measured?: Measured }
/** 시작할 때의 숫자. 계획과 실제의 차이와 하지 않은 운동을 안다. */
export type Planned = { exerciseId: string; name: string; sets: SetNumbers[] }
/** 이름을 함께 담아, 루틴을 고치거나 지워도 지난 기록은 바뀌지 않는다. */
export type RecordFile = {
  id: string
  /** cardio는 차례와 상관없이 따로 한 유산소다. */
  kind: 'routine' | 'run' | 'cardio'
  routineId?: string
  routineName?: string
  date: string
  startedAt: string
  endedAt: string
  gym: string
  exercises: DoneExercise[]
  memos: Memo[]
  /** 이 값이 생기기 전의 기록과 러닝 날에는 없다. */
  planned?: Planned[]
  /** 이미 넣은 워치의 체크. */
  watchEvents?: string[]
}

/** 하나라도 했을 때만 마친 것이다. 메모만 남긴 날은 차례도 넘기지 않는다. 운동도 메모도 없는 러닝은 예전에 `러닝 했어요`로 적은 것이다. */
export const isCompleted = (r: RecordFile) => r.exercises.length > 0 || (r.kind === 'run' && r.memos.length === 0)
/** 차례를 넘기고 오늘 할 것을 마치게 하는 기록. 따로 한 유산소는 아무것도 바꾸지 않는다. */
export const takesTurn = (r: RecordFile) => r.kind !== 'cardio' && isCompleted(r)

export type RunSection = SetNumbers & { id: string }

export type AppState = {
  exercises: Exercise[]
  routines: Routine[]
  schedule: Schedule
  plans: Plan[]
  /** 러닝 목표. 목표를 받기 전의 파일에는 없다. */
  runPlans?: RunPlan[]
  /** 루틴 탭에서 정해 둔 러닝의 구간. 정하지 않았으면 없다. */
  runSections?: RunSection[]
  /** 루틴 탭에서 정해 둔 따로 하는 유산소의 숫자. 운동의 `id`로 찾는다. */
  soloNumbers?: Record<string, SetNumbers>
  /** 이미 쓴 루틴의 계획과 러닝 목표. */
  usedPlanIds: string[]
  gym: string
  /** 쉬는 시간이 끝나면 알린다. 없으면 켜진 것이다. */
  restAlarm?: boolean
  /** 앱이 만료되기 전에 알린다. 없으면 켜진 것이다. */
  renewalAlarm?: boolean
}
