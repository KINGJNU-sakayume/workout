import { summary } from './summary.ts'
import { RUN } from './today.ts'
import { unitOf, type RecordFile } from './types.ts'

/** 열어 볼 것이 있는 기록. 러닝의 거리와 시간은 건강 앱에서 가져온 뒤에 생긴다. */
export const hasDetail = (r: RecordFile) => r.kind === 'routine'

export function recordsOn(records: RecordFile[], date: string): RecordFile[] {
  return records.filter((r) => r.date === date && hasDetail(r)).sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt))
}

export function historyTitle(r: RecordFile): string {
  const [, month, day] = r.date.split('-').map(Number)
  return `${month}월 ${day}일 ${r.kind === 'run' ? RUN : r.routineName}`
}

export function historyStats(r: RecordFile): string {
  const { minutes, sets, volume } = summary(r)
  return [minutes !== null && `${minutes}분`, sets > 0 && `${sets}세트`, volume > 0 && `${volume.toLocaleString('ko-KR')}kg`].filter(Boolean).join(', ')
}

/** 세트를 하지 않은 운동에 쓴 메모도 맨 아래에 남긴다. */
export function historyRows(r: RecordFile): { name: string; numbers: string; memos: string[] }[] {
  const memosOf = (id: string) => r.memos.filter((m) => m.exerciseId === id).map((m) => m.text)
  const others = new Map(r.memos.filter((m) => !r.exercises.some((e) => e.exerciseId === m.exerciseId)).map((m) => [m.exerciseId, m.name]))
  return [
    ...r.exercises.map((e) => ({
      name: e.name, numbers: e.sets.map((s) => (s.weight === null ? `${s.reps}${unitOf(e.load)}` : `${s.weight}×${s.reps}`)).join(', '), memos: memosOf(e.exerciseId),
    })),
    ...[...others].map(([id, name]) => ({ name, numbers: '', memos: memosOf(id) })),
  ]
}
