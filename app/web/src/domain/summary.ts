import { cardioText } from './cardio.ts'
import { unitOf, type DoneExercise, type RecordFile } from './types.ts'

/** 너비는 줄 전체를 1로 본 값이다. */
export type SummaryRow = { name: string; blocks: { text: string; width: number }[] }

/** 무게를 들어 올린 운동만 무게로 센다. 도와주는 무게와 맨몸은 횟수로 그린다. */
const lifted = (e: DoneExercise) => e.load === 'weight' && e.sets.every((s) => s.weight !== null)

export function summary(r: RecordFile): { minutes: number | null; sets: number; volume: number; rows: SummaryRow[]; cardio: { name: string; text: string }[] } {
  // 유산소는 세트 수, 무게, 블록에 넣지 않고 아래에 한 줄씩 쓴다.
  const strength = r.exercises.filter((e) => e.load !== 'cardio')
  const sizes = strength.map((e) => e.sets.map((s) => (lifted(e) ? s.weight! * s.reps : s.reps)))
  const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)
  const widest = (byWeight: boolean) => Math.max(1, ...sizes.filter((_, i) => lifted(strength[i]) === byWeight).map(sum))
  const full = { weight: widest(true), reps: widest(false) }
  return {
    // 옮겨 온 기록은 걸린 시간을 모를 수 있다. 그때는 끝난 시각이 시작한 시각과 같다.
    minutes: r.endedAt === r.startedAt ? null : Math.round((Date.parse(r.endedAt) - Date.parse(r.startedAt)) / 60_000),
    sets: sum(strength.map((e) => e.sets.length)),
    volume: sum(strength.flatMap((e) => (e.load === 'weight' ? e.sets.map((s) => (s.weight ?? 0) * s.reps) : []))),
    cardio: r.exercises.filter((e) => e.load === 'cardio').map((e) => ({ name: e.name, text: e.sets.map((s) => cardioText(s)).join(' / ') })),
    rows: strength.map((e, i) => ({
      name: e.name,
      blocks: e.sets.map((s, j) => ({
        text: lifted(e) ? `${s.weight}×${s.reps}` : `${s.reps}${unitOf(e.load)}`,
        width: sizes[i][j] / (lifted(e) ? full.weight : full.reps),
      })),
    })),
  }
}
