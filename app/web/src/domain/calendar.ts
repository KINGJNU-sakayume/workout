import { planDays, type DayPlan } from '../../../../packages/schedule/src/schedule.ts'
import { CARDIO_PART } from './cardio.ts'
import { hasDetail } from './history.ts'
import { RUN, todayView, unique } from './today.ts'
import { isCompleted, takesTurn, type AppState, type RecordFile } from './types.ts'

export type Day = {
  date: string
  when: 'past' | 'today' | 'ahead'
  /** 한 것의 그때 이름. */
  done: string[]
  /** 지났는데 한 것이 없는 날. 보여주기만 하고 기록이나 차례에는 넣지 않는다. */
  rest?: true
  /** 할 것. */
  plan?: DayPlan
  /** 누르면 여는 것. */
  opens?: 'records' | 'choices'
}

const AHEAD = 7
/** 이날부터 빈 날을 휴식으로 보여준다. 그 전에는 기록이 없어 쉬었는지 알 수 없다. */
const REST_FROM = '2026-12-01'
const DAY = 86_400_000
const iso = (time: number) => new Date(time).toISOString().slice(0, 10)
export const addDays = (date: string, days: number) => iso(Date.parse(date) + days * DAY)

export function shiftMonth(month: string, by: number): string {
  const [year, number] = month.split('-').map(Number)
  return iso(Date.UTC(year, number - 1 + by, 1)).slice(0, 7)
}

/** 아직 마치지 않은 첫날. 앞날은 이날부터 센다. */
export function openFrom(state: AppState, records: RecordFile[], today: string): string {
  const { plan, done } = todayView(state, records, today)
  // 마치고 휴식을 골랐으면 오늘 더 할 것은 없다.
  const resting = plan.kind === 'rest' && records.some((r) => r.date === today && takesTurn(r))
  return done || resting ? addDays(today, 1) : today
}

/** 한 달을 일요일부터 한 주씩. 다른 달의 칸은 null이다. */
export function monthDays(state: AppState, records: RecordFile[], today: string, month: string): (Day | null)[][] {
  const from = openFrom(state, records, today)
  const last = addDays(today, AHEAD)
  const count = (Date.parse(last) - Date.parse(from)) / DAY + 1
  const plans = new Map(planDays(state.schedule, from, count).map(({ date, plan }) => [date, plan]))
  const day = (date: string): Day => {
    const own = records.filter((r) => r.date === date).sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt))
    const done = [...new Set(own.filter(isCompleted).map((r) => (r.kind === 'run' ? RUN : r.kind === 'cardio' ? CARDIO_PART : r.routineName ?? '')))]
    const plan = plans.get(date)
    const opens = plan ? 'choices' as const : own.some(hasDetail) ? 'records' as const : undefined
    return { date, when: date === today ? 'today' : date < today ? 'past' : 'ahead', done,
      ...(done.length === 0 && date >= REST_FROM && date < today && { rest: true as const }), ...(plan && { plan }), ...(opens && { opens }) }
  }

  const first = Date.parse(`${month}-01`)
  const next = Date.parse(`${shiftMonth(month, 1)}-01`)
  const cells: (Day | null)[] = Array(new Date(first).getUTCDay()).fill(null)
  for (let time = first; time < next; time += DAY) cells.push(day(iso(time)))
  while (cells.length % 7) cells.push(null)
  return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7))
}

/** 하루에 고를 수 있는 것. 고른 뒤에도 자리가 바뀌지 않는다. */
export function dayChoices(state: AppState): DayPlan[] {
  const { mode, slots, weekly } = state.schedule
  const order: DayPlan[] = mode === 'cycle' ? slots.map((s) => s.activity) : weekly
  return unique<DayPlan>([
    ...order.filter((p) => p.kind !== 'rest'), ...state.routines.map((r): DayPlan => ({ kind: 'routine', routineId: r.id })),
    { kind: 'run' }, { kind: 'rest' },
  ])
}
