// 클로드가 읽을 요약. 심박수와 내부 번호는 넣지 않는다. 형식은 docs/superpowers/specs/2026-12-23-life-hub-design.md에 있다.
import { planDays } from '../../../../packages/schedule/src/schedule.ts'
import { addDays, openFrom } from './calendar.ts'
import { partsOf } from './cardio.ts'
import { currentGoal, todayExercises } from './numbers.ts'
import type { AppState, RecordFile, SetNumbers } from './types.ts'

const DAYS = 56
const MAX_BYTES = 900 * 1024

const numbers = ({ name, weight, reps, incline, speed, distance }: SetNumbers): SetNumbers => ({
  ...(name && { name }), weight, reps, ...(incline != null && { incline }), ...(speed != null && { speed }), ...(distance != null && { distance }),
})
const section = ({ name, reps, speed, incline }: SetNumbers) => ({ name, seconds: reps, speed, ...(incline != null && { incline }) })
const bytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length

/** 요약에 넣는 기록. 최근 것부터다. */
export const recentRecords = (records: RecordFile[], today: string): RecordFile[] =>
  records.filter((r) => r.date > addDays(today, -DAYS)).sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))

export type HubSummary = ReturnType<typeof hubSummary>
/** 보낸 시각은 보낼 때 붙인다. 내용이 같으면 늘 같은 값이 나온다. */
export function hubSummary(state: AppState, all: RecordFile[], today: string, maxBytes = MAX_BYTES) {
  const goal = currentGoal(state)
  const base = {
    app: 'workout' as const, version: 1 as const, today, gym: state.gym,
    exercises: state.exercises.map(({ id, name, part, load, step, fields }) => ({ id, name, part, load, step, ...(fields && { fields }) })),
    // 루틴의 기본 숫자가 아니라 다음에 띄울 숫자다. 카드의 `지금`이 앱과 같아진다.
    routines: state.routines.map(({ id, name }) => ({
      id, name, items: todayExercises(state, id, all, today).list.map((e) => ({ exerciseId: e.exercise.id, sets: e.sets.map(numbers), rest: e.rest })),
    })),
    next: planDays(state.schedule, openFrom(state, all, today), 7).map(({ date, plan }) => ({ date, ...plan })),
    // goal은 다음 러닝에 한 번 쓸 목표, usual은 목표가 없을 때 쓰는 정해 둔 구간이다.
    ...((goal || state.runSections) && { run: {
      ...(goal && { goal: { sections: goal.sets.map(section), ...(goal.note && { note: goal.note }) } }),
      ...(state.runSections && { usual: state.runSections.map(section) }),
    } }),
  }
  const records: ReturnType<typeof recordOf>[] = []
  let size = bytes({ ...base, records })
  for (const record of recentRecords(all, today)) {
    const next = recordOf(record)
    size += bytes(next) + 1
    if (size > maxBytes) break // 오래된 것부터 뺀다
    records.push(next)
  }
  return { ...base, records: records.reverse() }
}

function recordOf(r: RecordFile) {
  return {
    id: r.id, kind: r.kind, ...(r.kind === 'routine' && { routineId: r.routineId, routineName: r.routineName }),
    date: r.date, startedAt: r.startedAt, endedAt: r.endedAt, gym: r.gym,
    exercises: r.exercises.map(({ exerciseId, name, load, sets }) => ({ exerciseId, name, load, sets: sets.flatMap(partsOf).map(numbers) })),
    ...(r.planned && { planned: r.planned.map(({ exerciseId, name, sets }) => ({ exerciseId, name, sets: sets.map(numbers) })) }),
    memos: r.memos.map(({ exerciseId, name, afterSet, weight, reps, text }) => ({ exerciseId, name, afterSet, weight, reps, text })),
  }
}
