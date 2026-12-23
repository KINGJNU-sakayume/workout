// 화면이 보는 데이터와 폰에 쓰는 순서. 화면은 바로 바뀌고, 저장은 될 때까지 다시 한다.
import { addDays, changeDay, complete, type DayPlan } from '../../../packages/schedule/src/schedule.ts'
import { isCompleted, type AppState, type RecordFile } from './domain/types.ts'
import { openFrom } from './domain/calendar.ts'
import { activityOf } from './domain/today.ts'
import { addToRecord, applyWatch, recordOf, type WatchBatch } from './domain/watch.ts'
import { addMemo, finish, localDate, start, type Active } from './domain/workout.ts'
import { isActive, isRecord, isState } from './files.ts'
import type { Native } from './native.ts'

const REMOVED = Symbol('지울 파일')
const LAST_STATE = 'state-last'
const RETRY_SECONDS = [1, 2, 4, 5]

/** 파일 이름에 쓸 수 있는 소문자와 숫자만 쓴다. */
export function newId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('')
}

const doneSets = (a: Active | null) => a?.exercises.flatMap((e) => e.sets.filter((s) => s.done)) ?? []

export class Store {
  state: AppState
  records: RecordFile[]
  active: Active | null
  /** 저장에 실패해 아직 폰에 없는 세트. */
  unsaved: Set<string> = new Set()

  private readonly native: Native
  private readonly now: () => Date
  private readonly listeners = new Set<() => void>()
  /** 아직 쓰지 못한 파일의 최신 내용. 넣은 순서대로 쓴다. */
  private readonly pending = new Map<string, unknown>()
  private writing: Promise<unknown> = Promise.resolve()
  private savedActive: Active | null
  private failures = 0
  private ending: Promise<RecordFile | null | 'unsaved'> | undefined
  private timer: ReturnType<typeof setTimeout> | undefined

  private constructor(native: Native, now: () => Date, state: AppState, records: RecordFile[], active: Active | null) {
    this.native = native
    this.now = now
    this.state = state
    this.records = records
    this.active = active
    this.savedActive = active
  }

  static async open(native: Native, now: () => Date, seed: AppState): Promise<Store> {
    const files = await native.readAll()
    // 모양이 다른 파일은 지우지 않고 옆에 남긴 뒤, 나머지로 연다.
    const records: RecordFile[] = []
    for (const [name, value] of Object.entries(files)) {
      const fits = name.startsWith('records/') ? isRecord : name === 'active' ? isActive : isState
      if (!fits(value)) {
        await native.setAside(name)
        delete files[name]
      } else if (name.startsWith('records/')) records.push(value as RecordFile)
    }
    // 루틴 파일을 잃으면 지난번에 열었을 때의 것으로 돌린다.
    const state = (files.state ?? files[LAST_STATE] ?? seed) as AppState
    const store = new Store(native, now, state, records, (files.active as Active) ?? null)
    store.fillTurnFrom()
    if (files.state) store.put(LAST_STATE, store.state)
    if (!files.state || store.state !== state) store.put('state', store.state)
    store.countMissed()
    // 끝내는 도중에 꺼졌으면 남은 일을 마저 한다.
    const finished = store.active && records.find((r) => r.id === store.active!.id)
    if (finished) store.settle(finished, store.active!.planId)
    void store.flush()
    return store
  }

  /** 순서에 휴식을 넣을 수 있기 전의 파일에는 차례가 시작된 날이 없다. */
  private fillTurnFrom(): void {
    const { schedule } = this.state
    if (schedule.turnFrom) return
    const last = this.records.filter(isCompleted).map((r) => r.date).sort().at(-1)
    this.state = { ...this.state, schedule: { ...schedule, turnFrom: last ? addDays(last, 1) : this.today } }
  }

  get today(): string {
    return localDate(this.now())
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  startWorkout(routineId: string): void {
    if (this.active) return
    const active = start(this.state, routineId, this.records, this.now(), newId)
    if (active.exercises.length > 0) this.updateActive(active)
  }

  updateActive(next: Active): void {
    if (next === this.active) return
    this.active = next
    this.put('active', next)
    this.changed()
  }

  /** 폰에 쓴 뒤에만 참이다. 실패하면 메모는 들어가지 않고, 쓰던 글은 화면이 들고 있는다. */
  saveMemo(text: string, exercise?: number): Promise<boolean> {
    return this.inTurn(async () => {
      if (!this.active) return false
      const base = this.active
      const withMemo = addMemo(base, text, newId, exercise)
      if (withMemo === base) return false
      try {
        await this.native.write('active', withMemo)
      } catch {
        return false
      }
      if (!this.active) return false
      this.savedActive = withMemo
      // 쓰는 사이에 세트를 마쳤으면 그것까지 합쳐 다시 쓴다.
      const changedMeanwhile = this.active !== base
      this.active = { ...this.active, memos: withMemo.memos }
      if (changedMeanwhile) this.put('active', this.active)
      else this.pending.delete('active')
      this.changed()
      return true
    })
  }

  /** 기록, 차례, 하던 운동 지우기 순서로 쓴다. 어디서 꺼져도 다시 열 때 이어서 한다. */
  finishWorkout(at = this.now()): Promise<RecordFile | null | 'unsaved'> {
    return this.ending ??= this.end(at).finally(() => { this.ending = undefined })
  }

  /** 폰에 없는 세트가 있으면 끝내지 않는다. 끝낸 뒤에는 저장 안 됨을 알릴 곳이 없다. */
  private async end(at: Date): Promise<RecordFile | null | 'unsaved'> {
    if (this.pending.has('active')) await this.flush()
    if (this.unsaved.size > 0) return 'unsaved'
    if (!this.active) return null
    const { planId } = this.active
    const record = finish(this.active, at)
    if (record) {
      this.records = [...this.records, record]
      this.put(`records/${record.id}`, record)
      this.settle(record, planId)
    } else {
      this.active = null
      this.put('active', REMOVED)
    }
    this.changed()
    return record
  }

  /** 워치에서 한 체크를 넣고, 폰에 쓴 것의 번호를 돌려준다. 나머지는 워치가 다시 보낸다. */
  async fromWatch({ workout, events }: WatchBatch): Promise<string[]> {
    const mine = events.filter((e) => e.type !== 'end')
    if (mine.length === 0) return []
    if (this.active?.id === workout.id) this.updateActive(mine.reduce(applyWatch, this.active))
    else {
      const before = this.records.find((r) => r.id === workout.id)
      const after = mine.reduce(addToRecord, before ?? recordOf(workout))
      if (after !== before && (before || isCompleted(after))) this.replaceRecord(before, after, workout.planId)
    }
    await this.flush()
    return this.pending.has('active') || this.pending.has(`records/${workout.id}`) ? [] : mine.map((e) => e.id)
  }

  private replaceRecord(before: RecordFile | undefined, after: RecordFile, planId: string | undefined): void {
    this.records = [...this.records.filter((r) => r !== before), after]
    this.put(`records/${after.id}`, after)
    if (isCompleted(after) && !(before && isCompleted(before))) {
      this.usePlan(planId)
      this.count(after)
    }
    this.changed()
  }

  markRunDone(): void {
    const date = this.today
    if (this.records.some((r) => r.date === date && r.kind === 'run')) return
    const at = this.now().toISOString()
    const record: RecordFile = {
      id: newId(), kind: 'run', date, startedAt: at, endedAt: at, gym: '', exercises: [], memos: [],
      turnBefore: this.state.schedule.nextSlotId, turnFromBefore: this.state.schedule.turnFrom,
    }
    this.records = [...this.records, record]
    this.put(`records/${record.id}`, record)
    this.count(record)
    this.changed()
  }

  /** 지금 취소할 수 있는 오늘의 `러닝 했어요`. 뒤에 다른 운동을 했으면 차례를 되돌릴 수 없다. */
  get cancellableRun(): RecordFile | undefined {
    if (this.active) return
    const run = this.records.find((r) => r.date === this.today && r.turnBefore !== undefined)
    const later = run && this.records.some((r) => r !== run && Date.parse(r.startedAt) > Date.parse(run.startedAt))
    return later ? undefined : run
  }

  /** 차례를 먼저 쓰고 기록을 지운다. 그 사이에 꺼지면 다시 열 때 남은 기록을 세어 취소하기 전과 같아진다. */
  cancelRun(): void {
    const run = this.cancellableRun
    if (!run) return
    const { schedule } = this.state
    const slot = schedule.slots.find((s) => s.id === run.turnBefore)
    this.state = { ...this.state, schedule: {
      ...schedule, ...(slot && { nextSlotId: slot.id, turnFrom: run.turnFromBefore ?? schedule.turnFrom }),
      countedRecordIds: schedule.countedRecordIds.filter((id) => id !== run.id),
    } }
    this.records = this.records.filter((r) => r !== run)
    this.put('state', this.state)
    this.put(`records/${run.id}`, REMOVED)
    this.changed()
  }

  /** 건강 앱의 러닝을 넣는다. 그날 `러닝 했어요`로 적은 것은 이것으로 바꾸고 차례는 다시 움직이지 않는다. */
  importRun({ id, date, startedAt, endedAt }: Pick<RecordFile, 'id' | 'date' | 'startedAt' | 'endedAt'>): void {
    const asked = this.records.filter((r) => r.kind === 'run' && r.date === date && !r.imported)
    if (asked.length === 0 && this.records.some((r) => r.id === id)) return
    const record: RecordFile = { id, kind: 'run', date, startedAt, endedAt, gym: '', exercises: [], memos: [], imported: true }
    this.records = [...this.records.filter((r) => r.id !== id && !asked.includes(r)), record]
    if (asked.length > 0) {
      // 센 것으로 먼저 적어야 도중에 꺼져도 두 번 세지 않는다.
      const { schedule } = this.state
      const countedRecordIds = [...schedule.countedRecordIds.filter((counted) => counted !== id), id]
      this.state = { ...this.state, schedule: { ...schedule, countedRecordIds } }
      this.put('state', this.state)
      this.put(`records/${id}`, record)
      for (const r of asked) this.put(`records/${r.id}`, REMOVED)
    } else {
      this.put(`records/${id}`, record)
      this.count(record)
    }
    this.changed()
  }

  changeToday(plan: DayPlan): void {
    this.changeDay(this.today, plan)
  }

  /** 오늘이나 앞날에 할 것을 바꾼다. */
  changeDay(date: string, plan: DayPlan): void {
    const { today, records } = this
    this.edit((state) => {
      const { schedule } = state
      // 오늘 이미 하나를 마쳤으면 차례는 벌써 움직였다. 오늘 더 할 것만 적어 둔다.
      const next = date === today && records.some((r) => r.date === today && isCompleted(r))
        ? { ...schedule, overrides: { ...schedule.overrides, [today]: plan } }
        : changeDay(schedule, openFrom(state, records, today), date, plan)
      return { ...state, schedule: next }
    })
  }

  /** 루틴, 순서, 운동, 설정을 고친다. 바로 저장한다. */
  edit(change: (state: AppState) => AppState): void {
    const next = change(this.state)
    if (next === this.state) return
    this.state = next
    this.put('state', next)
    this.changed()
  }

  /** 지금 바로 다시 저장한다. 한 번 해 본 결과가 나오면 끝난다. */
  retry(): Promise<void> {
    return this.flush()
  }

  private settle(record: RecordFile, planId: string | undefined): void {
    const completed = isCompleted(record)
    if (completed) this.usePlan(planId)
    if (completed) this.count(record)
    else this.put('state', this.state)
    this.active = null
    this.put('active', REMOVED)
  }

  private usePlan(planId: string | undefined): void {
    if (planId && !this.state.usedPlanIds.includes(planId)) this.state = { ...this.state, usedPlanIds: [...this.state.usedPlanIds, planId] }
  }

  /** 기록만 쓰고 꺼졌거나 루틴 파일을 되돌렸으면, 아직 세지 않은 기록을 한 날 순서대로 센다. */
  private countMissed(): void {
    const { countedRecordIds } = this.state.schedule
    const missed = this.records.filter((r) => isCompleted(r) && !countedRecordIds.includes(r.id))
    if (missed.length === 0) return
    let { schedule } = this.state
    for (const r of missed.sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt))) {
      schedule = complete(schedule, { id: r.id, date: r.date, activity: activityOf(r) }, { today: r.date, laterRecordExists: false })
    }
    this.state = { ...this.state, schedule }
    this.put('state', this.state)
  }

  private count(record: RecordFile): void {
    const laterRecordExists = this.records.some((r) => r.id !== record.id && Date.parse(r.startedAt) > Date.parse(record.startedAt))
    // 쉬기로 한 날에 뒤늦게 한 것이 생기면 쉬는 날이 아니다.
    const { [record.date]: chosen, ...others } = this.state.schedule.overrides
    const before = chosen?.kind === 'rest' && record.date === this.today ? { ...this.state.schedule, overrides: others } : this.state.schedule
    const schedule = complete(before, { id: record.id, date: record.date, activity: activityOf(record) }, { today: this.today, laterRecordExists })
    this.state = { ...this.state, schedule }
    this.put('state', this.state)
  }

  private put(name: string, value: unknown): void {
    this.pending.delete(name) // 순서를 맨 뒤로 옮긴다
    this.pending.set(name, value)
    void this.flush()
  }

  /** 파일을 쓰는 일은 한 번에 하나만 한다. */
  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    const result = this.writing.then(work)
    this.writing = result.catch(() => {})
    return result
  }

  private flush(): Promise<void> {
    return this.inTurn(async () => {
      try {
        while (this.pending.size > 0) {
          const [name, value] = this.pending.entries().next().value!
          if (value === REMOVED) await this.native.remove(name)
          else await this.native.write(name, value)
          if (name === 'active') this.savedActive = value === REMOVED ? null : (value as Active)
          if (this.pending.get(name) === value) this.pending.delete(name)
        }
        this.failures = 0
        this.markUnsaved([])
      } catch {
        const saved = new Set(doneSets(this.savedActive).map((s) => s.id))
        this.markUnsaved(doneSets(this.active).map((s) => s.id).filter((id) => !saved.has(id)))
        this.retryLater()
      }
    })
  }

  private retryLater(): void {
    clearTimeout(this.timer)
    const seconds = RETRY_SECONDS[Math.min(this.failures++, RETRY_SECONDS.length - 1)]
    this.timer = setTimeout(() => void this.flush(), seconds * 1000)
  }

  private markUnsaved(ids: string[]): void {
    if (ids.length === this.unsaved.size && ids.every((id) => this.unsaved.has(id))) return
    this.unsaved = new Set(ids)
    this.changed()
  }

  private changed(): void {
    for (const fn of this.listeners) fn()
  }
}
