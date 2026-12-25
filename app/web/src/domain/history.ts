import { CARDIO_PART, cardioText, minuteParts } from './cardio.ts'
import { runNumbers } from './run.ts'
import { summary } from './summary.ts'
import { RUN } from './today.ts'
import { unitOf, type RecordFile } from './types.ts'

/** 열어 볼 것이 있는 기록. 예전에 `러닝 했어요`로 적은 것에는 숫자가 없다. */
export const hasDetail = (r: RecordFile) => r.kind === 'routine' || r.exercises.length > 0 || r.memos.length > 0

export function recordsOn(records: RecordFile[], date: string): RecordFile[] {
  return records.filter((r) => r.date === date && hasDetail(r)).sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt))
}

export function historyTitle(r: RecordFile): string {
  const [, month, day] = r.date.split('-').map(Number)
  return `${month}월 ${day}일 ${r.kind === 'run' ? RUN : r.kind === 'cardio' ? CARDIO_PART : r.routineName}`
}

export function historyStats(r: RecordFile): string {
  if (r.kind === 'run') {
    const run = runNumbers([r])
    return run ? `${run.km.toFixed(1)}km, ${run.minutes}분, 1km마다 ${run.pace}` : ''
  }
  if (r.kind === 'cardio') {
    const sets = r.exercises.flatMap((e) => e.sets)
    const run = runNumbers([r])
    return sets.length === 0 ? '' : `${run ? `${run.km.toFixed(1)}km, ` : ''}${Math.round(sets.reduce((sum, s) => sum + s.reps, 0) / 60)}분`
  }
  const { minutes, sets, volume } = summary(r)
  return [minutes !== null && `${minutes}분`, sets > 0 && `${sets}세트`, volume > 0 && `${volume.toLocaleString('ko-KR')}kg`].filter(Boolean).join(', ')
}

/** 세트를 하지 않은 운동에 쓴 메모도 맨 아래에 남긴다. */
export function historyRows(r: RecordFile): { name: string; numbers: string; memos: string[] }[] {
  const memosOf = (id: string) => r.memos.filter((m) => m.exerciseId === id).map((m) => m.text)
  const others = new Map(r.memos.filter((m) => !r.exercises.some((e) => e.exerciseId === m.exerciseId)).map((m) => [m.exerciseId, m.name]))
  return [
    ...r.exercises.map((e) => ({
      name: e.name, numbers: e.load === 'cardio' ? e.sets.flatMap(minuteParts).map((p) => cardioText(p)).join('\n') : e.sets.map((s) => (s.weight === null ? `${s.reps}${unitOf(e.load)}` : `${s.weight}×${s.reps}`)).join(', '), memos: memosOf(e.exerciseId),
    })),
    ...[...others].map(([id, name]) => ({ name, numbers: '', memos: memosOf(id) })),
  ]
}
