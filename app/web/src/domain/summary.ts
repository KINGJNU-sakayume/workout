import { cardioText, minuteParts } from './cardio.ts'
import type { DoneExercise, RecordFile } from './types.ts'

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)

/** 유산소는 세트 수와 무게에 넣지 않는다. */
export function summary(r: RecordFile): { minutes: number | null; sets: number; volume: number } {
  return {
    // 옮겨 온 기록은 걸린 시간을 모를 수 있다. 그때는 끝난 시각이 시작한 시각과 같다.
    minutes: r.endedAt === r.startedAt ? null : Math.round((Date.parse(r.endedAt) - Date.parse(r.startedAt)) / 60_000),
    sets: sum(r.exercises.filter((e) => e.load !== 'cardio').map((e) => e.sets.length)),
    volume: sum(r.exercises.flatMap((e) => (e.load === 'weight' ? e.sets.map((s) => (s.weight ?? 0) * s.reps) : []))),
  }
}

/** 결과 이미지의 운동 하나. 왼쪽에 무게와 세트 수, 오른쪽에 횟수를 쓴다. */
export type ShareRow = { name: string; lines: { main: string; side: string }[] }

/** 한 순서대로. 무게가 바뀌면 줄을 나눈다. */
export const shareRows = (r: RecordFile): ShareRow[] => r.exercises.map((e) => ({ name: e.name, lines: linesOf(e) }))

function linesOf({ load, sets }: DoneExercise): ShareRow['lines'] {
  if (load === 'cardio') return sets.flatMap(minuteParts).map((s) => ({ main: cardioText(s, ['minutes']), side: cardioText(s, ['incline', 'speed', 'distance']) }))
  const label = (s: DoneExercise['sets'][number]) =>
    load === 'time' ? `${s.reps}초 ` : s.weight === null ? '' : `${s.weight}kg ${load === 'assist' ? '도움 ' : ''}`
  const groups: { label: string; reps: number[] }[] = []
  for (const s of sets) {
    const last = groups.at(-1)
    if (last?.label === label(s)) last.reps.push(s.reps)
    else groups.push({ label: label(s), reps: [s.reps] })
  }
  return groups.map((g) => ({ main: `${g.label}${g.reps.length}세트`, side: load === 'time' ? '' : `${g.reps.join(', ')}회` }))
}
