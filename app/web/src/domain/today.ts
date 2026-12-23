import { passRests, planDays, type Activity, type DayPlan } from '../../../../packages/schedule/src/schedule.ts'
import { isCompleted, type AppState, type RecordFile } from './types.ts'

export const RUN = '러닝'
export const REST = '휴식'
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토']

export const same = (a: DayPlan, b: DayPlan) =>
  a.kind === 'routine' && b.kind === 'routine' ? a.routineId === b.routineId : a.kind === b.kind
export const activityOf = (r: RecordFile): Activity => (r.kind === 'run' ? { kind: 'run' } : { kind: 'routine', routineId: r.routineId! })
export const unique = <T extends DayPlan>(plans: T[]) => plans.filter((p, i) => plans.findIndex((q) => same(p, q)) === i)

export function planName(state: AppState, plan: DayPlan): string {
  if (plan.kind === 'routine') return state.routines.find((r) => r.id === plan.routineId)?.name ?? ''
  return plan.kind === 'run' ? RUN : REST
}

/** 오늘 할 것, 또는 오늘 마친 것. 마친 뒤 다른 것을 고르면 그것을 할 차례가 된다. */
export function todayView(state: AppState, records: RecordFile[], today: string): { plan: DayPlan; name: string; done?: RecordFile } {
  const finished = records.filter((r) => r.date === today && isCompleted(r)).sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))
  const chosen = state.schedule.overrides[today]
  // 마친 뒤에 고른 휴식도 보여준다. 휴식을 고른 뒤에 마친 것이 생기면 저장할 때 휴식을 지운다.
  // 고른 것을 이미 마쳤으면 그 기록을, 고르지 않았으면 마지막에 마친 것을 보여준다.
  const picked = chosen && finished.find((r) => same(activityOf(r), chosen))
  const more = chosen && !picked
  const done = more ? undefined : picked ?? finished[0]
  if (done) return { plan: activityOf(done), name: done.kind === 'run' ? RUN : done.routineName ?? '', done }
  const plan = more ? chosen : planDays(state.schedule, today, 1)[0].plan
  return { plan, name: planName(state, plan), done: undefined }
}

/** 차례의 것을 지금 차례부터 한 번씩. */
function upcoming(state: AppState, today: string): Activity[] {
  const { mode, slots, nextSlotId, weekly } = passRests(state.schedule, today)
  if (mode === 'weekly') {
    const tomorrow = new Date(`${today}T00:00:00Z`).getUTCDay() // 월요일부터 세면 내일의 자리다
    return unique([...weekly.slice(tomorrow), ...weekly.slice(0, tomorrow)].filter((p) => p.kind !== 'rest'))
  }
  const turn = Math.max(0, slots.findIndex((s) => s.id === nextSlotId))
  return [...slots.slice(turn), ...slots.slice(0, turn)].map((s) => s.activity).filter((p) => p.kind !== 'rest')
}

/** 오늘 대신 고를 수 있는 것. 지금 것 다음 차례부터이고 휴식은 맨 끝이다. */
export function choices(state: AppState, records: RecordFile[], today: string): DayPlan[] {
  const { plan, done } = todayView(state, records, today)
  const order = upcoming(state, today)
  const at = done ? -1 : order.findIndex((a) => same(a, plan))
  const all: DayPlan[] = [
    ...order.slice(at + 1), ...order.slice(0, at + 1),
    ...state.routines.map((r): Activity => ({ kind: 'routine', routineId: r.id })),
    { kind: 'run' }, { kind: 'rest' },
  ]
  return unique(all).filter((p) => !same(p, plan))
}

const dayNumber = (date: string) => Date.parse(date) / 86_400_000

export type RestView = { last: { name: string; days: number | null }[]; next?: { title: string; plan: DayPlan } }

/** 차례에 있는 것마다 마지막으로 한 지 며칠 됐는지. */
function lastDays(state: AppState, records: RecordFile[], today: string): RestView['last'] {
  const order = state.schedule.mode === 'cycle' ? state.schedule.slots.map((s) => s.activity) : state.schedule.weekly
  return unique(order.filter((p) => p.kind !== 'rest')).map((plan) => {
    const dates = records.filter((r) => isCompleted(r) && same(activityOf(r), plan)).map((r) => dayNumber(r.date))
    return { name: planName(state, plan), days: dates.length ? dayNumber(today) - Math.max(...dates) : null }
  })
}

export function restView(state: AppState, records: RecordFile[], today: string): RestView {
  const last = lastDays(state, records, today)
  const days = planDays(state.schedule, today, 15).slice(1)
  const index = days.findIndex((d) => d.plan.kind !== 'rest')
  if (index < 0) return { last }
  const { date, plan } = days[index]
  const day = index === 0 ? '내일' : `${WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]}요일`
  return { last, next: { title: `${day}은 ${planName(state, plan)}`, plan } }
}

/** 러닝 날. 마치기 전에도 뒤에도 러닝 다음에 할 것을 보여준다. */
export function runView(state: AppState, records: RecordFile[], today: string): RestView {
  const last = lastDays(state, records, today)
  // 마쳤으면 차례가 이미 넘어가 있다. 내일부터 센다.
  const done = records.some((r) => r.date === today && r.kind === 'run')
  const from = done ? new Date(Date.parse(today) + 86_400_000).toISOString().slice(0, 10) : today
  const next = planDays(state.schedule, from, 15).slice(done ? 0 : 1).find((d) => d.plan.kind !== 'rest')
  return next ? { last, next: { title: `다음은 ${planName(state, next.plan)}`, plan: next.plan } } : { last }
}
