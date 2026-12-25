// 루틴 탭에서 미리 정해 두는 러닝 구간과 따로 하는 유산소의 숫자.
import { cardioNumbers, cardioText, RUN_EXERCISE, SOLO_EXERCISE } from './cardio.ts'
import { lastSets } from './numbers.ts'
import type { AppState, Exercise, RecordFile, RunSection, SetNumbers } from './types.ts'

export const WALKING = '걷기'
export const RUNNING = '달리기'
const FIRST_SPEED: Record<string, number> = { [WALKING]: 3, [RUNNING]: 8 }
export const MOST_SECTIONS = 20
const UNSET = '지난번 숫자로 시작'

/** 모두 빼면 정하지 않은 것과 같다. */
function withSections(state: AppState, change: (sections: RunSection[]) => RunSection[]): AppState {
  const { runSections = [], ...rest } = state
  const next = change(runSections)
  return next.length ? { ...rest, runSections: next } : rest
}

/** 마지막 구간을 복사한다. 처음에는 걷기 5분이다. */
export const addSection = (state: AppState, id: string) => withSections(state, (list) => (list.length >= MOST_SECTIONS ? list
  : [...list, { ...(list.at(-1) ?? { name: WALKING, weight: null, reps: 300, speed: FIRST_SPEED[WALKING] }), id }]))

/** 걷기와 달리기를 바꾸면 속도도 그 이름으로 이미 정한 속도, 없으면 처음 속도로 바꾼다. */
export const setSection = (state: AppState, id: string, to: Partial<SetNumbers>) => withSections(state, (list) => list.map((s) => {
  if (s.id !== id) return s
  const renamed = to.name !== undefined && to.name !== s.name
  return { ...s, ...(renamed && { speed: list.find((x) => x.id !== id && x.name === to.name)?.speed ?? FIRST_SPEED[to.name!] ?? s.speed }), ...to }
}))
export const removeSection = (state: AppState, id: string) => withSections(state, (list) => list.filter((s) => s.id !== id))
export const restoreSection = (state: AppState, section: RunSection, index: number) =>
  withSections(state, (list) => (list.some((s) => s.id === section.id) ? list : list.toSpliced(index, 0, section)))
export const moveSection = (state: AppState, id: string, to: number) => withSections(state, (list) => {
  const from = list.findIndex((s) => s.id === id)
  return from < 0 ? list : list.toSpliced(from, 1).toSpliced(to, 0, list[from])
})

export const setSolo = (state: AppState, exerciseId: string, numbers: SetNumbers): AppState => ({ ...state, soloNumbers: { ...state.soloNumbers, [exerciseId]: numbers } })
export function clearSolo(state: AppState, exerciseId: string): AppState {
  const { soloNumbers, ...rest } = state
  const { [exerciseId]: _, ...left } = soloNumbers ?? {}
  return Object.keys(left).length ? { ...rest, soloNumbers: left } : rest
}

/** 따로 하는 유산소를 시작할 숫자. 정해 둔 것이 없으면 지난번에 따로 한 숫자다. */
export const soloNumbers = (state: AppState, records: RecordFile[], exercise: Exercise): SetNumbers =>
  cardioNumbers(exercise, state.soloNumbers?.[exercise.id] ?? lastSets(records, exercise.id, 'cardio')?.[0])

/** 유산소 화면의 줄. 따로 자주 하는 인클라인 걷기가 맨 위다. */
export const soloList = (state: AppState, records: RecordFile[]) => state.exercises.filter((e) => e.load === 'cardio')
  .sort((a, b) => Number(b.id === SOLO_EXERCISE) - Number(a.id === SOLO_EXERCISE))
  .map((exercise) => {
    const numbers = soloNumbers(state, records, exercise)
    const chosen = state.soloNumbers?.[exercise.id] !== undefined
    return { exercise, numbers, chosen, small: chosen ? cardioText(numbers) : UNSET }
  })

export const runText = (state: AppState) => state.runSections?.map((s) => cardioText(s).replaceAll(', ', ' ')).join(' → ') || UNSET
export function soloText(state: AppState): string {
  const chosen = soloList(state, []).filter((x) => x.chosen)
  return chosen.length === 1 ? `${chosen[0].exercise.name} ${chosen[0].small}` : chosen.map((x) => x.exercise.name).join(', ') || UNSET
}
/** 구간의 속도와 시간을 고칠 때 쓰는 운동. */
export const runExercise = (state: AppState) => state.exercises.find((e) => e.id === RUN_EXERCISE)
