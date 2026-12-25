// 오늘 화면 아래의 따로 하는 유산소 한 줄.
import { SOLO_EXERCISE } from './cardio.ts'
import { soloNumbers } from './preset.ts'
import { isCompleted, type AppState, type Exercise, type RecordFile, type SetNumbers } from './types.ts'

export type SoloView = { exercise: Exercise; numbers: SetNumbers; done: boolean; others: Exercise[] }

/** 고른 것(`picked`), 없으면 마지막에 따로 한 것, 그것도 없으면 인클라인 걷기. */
export function soloView(state: AppState, records: RecordFile[], today: string, picked?: string): SoloView | undefined {
  const list = state.exercises.filter((e) => e.load === 'cardio')
  const solos = records.filter((r) => r.kind === 'cardio' && isCompleted(r)).sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))
  const exercise = [picked, solos[0]?.exercises[0].exerciseId, SOLO_EXERCISE].map((id) => list.find((e) => e.id === id)).find((e) => e) ?? list[0]
  if (!exercise) return
  return {
    exercise, numbers: soloNumbers(state, records, exercise),
    done: solos.some((r) => r.date === today && r.exercises.some((e) => e.exerciseId === exercise.id)),
    others: list.filter((e) => e !== exercise),
  }
}
