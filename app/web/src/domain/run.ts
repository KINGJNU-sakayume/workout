// 러닝 날의 숫자와 그래프. 러닝 날의 기록만 센다.
import { kilometers } from './cardio.ts'
import { clock } from './text.ts'
import type { RecordFile } from './types.ts'

export type RunDay = { date: string; km: number; minutes: number; pace: string }
export type RunStats = { last: RunDay; month: { count: number; km: number }; bars: { date: string; km: number }[] }

const tenth = (value: number) => Math.round(value * 10) / 10
const BARS = 7

/** 거리를 알 수 없으면(예전에 `러닝 했어요`로 적은 것) 없다. 1km마다는 화면에 보이는 거리로 나눈다. */
export function runNumbers(records: RecordFile[]): Omit<RunDay, 'date'> | undefined {
  const sets = records.flatMap((r) => r.exercises.flatMap((e) => e.sets)).filter((s) => kilometers(s) !== null)
  if (sets.length === 0) return
  const seconds = sets.reduce((sum, s) => sum + s.reps, 0)
  const exact = sets.reduce((sum, s) => sum + kilometers(s)!, 0)
  const km = tenth(exact)
  return { km, minutes: Math.round(seconds / 60), pace: clock(Math.round(seconds / (km || exact))) }
}

/** 하루에 둘 이상이면 합친다. 아직 하나도 없으면 없다. */
export function runStats(records: RecordFile[], today: string): RunStats | undefined {
  const runs = records.filter((r) => r.kind === 'run' && runNumbers([r]))
  const days = [...new Set(runs.map((r) => r.date))].sort().map((date) => ({ date, ...runNumbers(runs.filter((r) => r.date === date))! }))
  const last = days.at(-1)
  if (!last) return
  const month = today.slice(0, 7)
  return {
    last,
    month: {
      count: runs.filter((r) => r.date.startsWith(month)).length,
      km: tenth(days.filter((d) => d.date.startsWith(month)).reduce((sum, d) => sum + d.km, 0)),
    },
    bars: days.slice(-BARS).map(({ date, km }) => ({ date, km })),
  }
}
