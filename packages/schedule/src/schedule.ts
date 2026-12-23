// 오늘 할 것을 정하는 규칙. 기준은 docs/design/DESIGN-ROUTINES.md의 `순서`다.
// 루틴의 이름은 모른다. 저장과 화면도 맡지 않는다.

export type Activity = { kind: 'routine'; routineId: string } | { kind: 'run' }
export type DayPlan = Activity | { kind: 'rest' }
/** 같은 것을 두 번 넣을 수 있어 자리마다 id가 있다. 휴식 자리는 하루가 지나면 마친 것이다. */
export type Slot = { id: string; activity: DayPlan }
/** 날짜는 모두 'YYYY-MM-DD'다. */
export type WorkoutRecord = { id: string; date: string; activity: Activity }
export type Schedule = {
  mode: 'cycle' | 'weekly'
  slots: Slot[]
  /** 다음 차례의 자리. 순서가 비었을 때만 null이다. */
  nextSlotId: string | null
  /** 그 차례가 시작되는 날. 마지막으로 한 날의 다음 날이다. 차례가 휴식일 때 지났는지 본다. */
  turnFrom?: string
  /** 월요일부터 일곱 개. */
  weekly: DayPlan[]
  /** 사용자가 바꾼 날. */
  overrides: Record<string, DayPlan>
  /** 이미 본 기록. 차례를 움직이지 않은 것도 넣는다. */
  countedRecordIds: string[]
}

const rest: DayPlan = { kind: 'rest' }

function same(a: DayPlan, b: DayPlan): boolean {
  return a.kind === 'routine' && b.kind === 'routine' ? a.routineId === b.routineId : a.kind === b.kind
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

function weekdayFromMonday(date: string): number {
  return (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7
}

/** 지금 차례부터 앞으로 가며 처음 만나는 같은 것의 다음 자리. 순서에 없으면 그대로다. */
function slotAfter(slots: Slot[], turn: number, done: DayPlan): number {
  for (let i = 0; i < slots.length; i++) {
    const at = (turn + i) % slots.length
    if (same(slots[at].activity, done)) return (at + 1) % slots.length
  }
  return turn
}

function turnIndex(schedule: Schedule): number {
  return schedule.slots.findIndex((slot) => slot.id === schedule.nextSlotId)
}

/** 그날이 되기 전에 지나간 휴식을 넘긴다. 휴식 자리 하나가 하루다. */
export function passRests(schedule: Schedule, date: string): Schedule {
  const { mode, slots } = schedule
  let turn = turnIndex(schedule)
  let since = schedule.turnFrom
  if (mode === 'weekly' || !since) return schedule
  while (slots[turn]?.activity.kind === 'rest' && since < date) {
    turn = (turn + 1) % slots.length
    since = addDays(since, 1)
  }
  return since === schedule.turnFrom ? schedule : { ...schedule, nextSlotId: slots[turn].id, turnFrom: since }
}

/** 무엇을 한 뒤의 차례. 순서에 없는 것과 휴식은 차례를 움직이지 않는다. */
function afterDoing(schedule: Schedule, date: string, done: DayPlan): Schedule {
  if (done.kind === 'rest' || !schedule.slots.some((slot) => same(slot.activity, done))) return schedule
  const next = addDays(date, 1)
  return {
    ...schedule, nextSlotId: schedule.slots[slotAfter(schedule.slots, turnIndex(schedule), done)].id,
    turnFrom: schedule.turnFrom && schedule.turnFrom > next ? schedule.turnFrom : next,
  }
}

/**
 * `from`부터 `count`일 동안 할 것. 날마다 계획대로 마친다고 보고 계산하며, 저장하지 않는다.
 * `from`은 아직 마치지 않은 첫날이다. 오늘 것을 마쳤으면 내일을 넣는다.
 */
export function planDays(schedule: Schedule, from: string, count: number): { date: string; plan: DayPlan }[] {
  let ahead = { ...schedule, turnFrom: schedule.turnFrom ?? from }
  return Array.from({ length: count }, (_, i) => {
    const date = addDays(from, i)
    ahead = passRests(ahead, date) as typeof ahead
    const usual = schedule.mode === 'weekly' ? schedule.weekly[weekdayFromMonday(date)] : ahead.slots[turnIndex(ahead)]?.activity
    const plan = schedule.overrides[date] ?? usual ?? rest
    if (schedule.mode === 'cycle') ahead = afterDoing(ahead, date, plan) as typeof ahead
    return { date, plan }
  })
}

/** 하루를 바꾼다. 원래 차례와 같은 것을 고르면 바꾼 적 없는 날로 돌아간다. */
export function changeDay(schedule: Schedule, from: string, date: string, plan: DayPlan): Schedule {
  if (date < from) throw new RangeError(`이미 지난 날은 바꿀 수 없다: ${date}`)
  const { [date]: _, ...overrides } = schedule.overrides
  const unchanged = { ...schedule, overrides }
  const days = (Date.parse(date) - Date.parse(from)) / 86_400_000
  const usual = planDays(unchanged, from, days + 1)[days].plan
  return same(usual, plan) ? unchanged : { ...schedule, overrides: { ...overrides, [date]: plan } }
}

/** 마친 기록 하나를 반영한다. `laterRecordExists`는 이 기록 뒤에 다른 기록이 있는지다. */
export function complete(
  schedule: Schedule, record: WorkoutRecord, now: { today: string; laterRecordExists: boolean },
): Schedule {
  if (schedule.countedRecordIds.includes(record.id)) return schedule
  const counted = { ...schedule, countedRecordIds: [...schedule.countedRecordIds, record.id] }
  if (schedule.mode === 'weekly' || schedule.slots.length === 0) return counted

  const then = passRests(counted, record.date)
  // 건강 앱에서 뒤늦게 들어온 러닝은 그날의 차례였고 그 뒤로 한 것이 없을 때만 센다.
  // 날이 지나도 차례는 움직이지 않으므로, 뒤에 한 것이 없으면 지금 차례가 그날의 차례다.
  const lateRun = record.activity.kind === 'run' && record.date < now.today
  if (lateRun && (now.laterRecordExists || !same(then.slots[turnIndex(then)].activity, record.activity))) return counted
  return afterDoing(then, record.date, record.activity)
}

export function addSlot(schedule: Schedule, slot: Slot): Schedule {
  return { ...schedule, slots: [...schedule.slots, slot], nextSlotId: schedule.nextSlotId ?? slot.id }
}

/** 차례인 자리가 빠지면 그다음에 남은 자리가 차례가 된다. */
function keepSlots(schedule: Schedule, keep: (slot: Slot) => boolean): Schedule {
  const turn = turnIndex(schedule)
  const fromTurn = [...schedule.slots.slice(turn), ...schedule.slots.slice(0, turn)]
  return { ...schedule, slots: schedule.slots.filter(keep), nextSlotId: fromTurn.find(keep)?.id ?? null }
}

/** 마지막 하나는 빼지 않는다. */
export function removeSlot(schedule: Schedule, slotId: string): Schedule {
  return schedule.slots.length <= 1 ? schedule : keepSlots(schedule, (slot) => slot.id !== slotId)
}

export function moveSlot(schedule: Schedule, slotId: string, toIndex: number): Schedule {
  const moved = schedule.slots.filter((slot) => slot.id === slotId)
  const slots = schedule.slots.filter((slot) => slot.id !== slotId)
  slots.splice(toIndex, 0, ...moved)
  return { ...schedule, slots }
}

/** 순서와 바꾼 날에서 빠지고, 요일에 넣어 둔 자리는 휴식이 된다. 지난 기록은 여기서 다루지 않는다. */
export function deleteRoutine(schedule: Schedule, routineId: string): Schedule {
  const deleted: Activity = { kind: 'routine', routineId }
  return {
    ...keepSlots(schedule, (slot) => !same(slot.activity, deleted)),
    weekly: schedule.weekly.map((plan) => (same(plan, deleted) ? rest : plan)),
    overrides: Object.fromEntries(Object.entries(schedule.overrides).filter(([, plan]) => !same(plan, deleted))),
  }
}
