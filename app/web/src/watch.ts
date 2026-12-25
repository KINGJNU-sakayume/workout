// 폰의 운동을 워치에 보내고, 워치에서 한 것을 받아 저장한다. 다 쉬었을 때 누가 알릴지도 정한다.
import { nextSection, nextText } from './domain/text.ts'
import type { RecordFile } from './domain/types.ts'
import { idleOf, measureNow, workoutForWatch, type WatchBatch } from './domain/watch.ts'
import { endsBy, finishTimer, type Active, type Timer } from './domain/workout.ts'
import type { Alarm, Native, WatchNative, WatchStatus } from './native.ts'
import type { Store } from './store.ts'

const KEPT = 300

export class WatchLink {
  /** 워치에서 운동을 끝냈을 때 부른다. */
  onEnd: (record: RecordFile | null) => void = () => {}

  private readonly store: Store
  private readonly native: Native & WatchNative
  private readonly now: () => Date
  private readonly listeners = new Set<() => void>()
  private status: WatchStatus = { reachable: false, recording: false, interrupted: false }
  private workoutId: string | undefined
  /** 이 운동을 워치가 잰 적이 있다. */
  private used = false
  private acked: string[] = []
  private sent = ''
  private seq = 0
  private alarms: { [kind in 'rest' | 'timer']?: Alarm[] } = {}
  private receiving: Promise<unknown> = Promise.resolve()
  private held = false
  private waiting: WatchBatch[] = []
  private ending = false
  /** 시간이 다 돼 워치가 재는 것을 멈췄다. */
  private over = false

  constructor(store: Store, native: Native & WatchNative, now: () => Date) {
    this.store = store
    this.native = native
    this.now = now
    this.workoutId = store.active?.id
    store.subscribe(() => this.update())
    native.onWatch((batches) => this.receive(batches), (status) => this.changeStatus(status))
    this.update()
  }

  get link(): 'none' | 'on' | 'lost' | 'ended' {
    if (!this.store.active) return 'none'
    if (this.status.interrupted) return 'ended'
    if (this.status.recording && this.status.reachable) return 'on'
    return this.used && !this.status.reachable ? 'lost' : 'none'
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  restart(): void {
    const { active } = this.store
    void this.native.startWatch(active ? measureNow(active) : 'strength').catch(() => {})
  }

  /** 메모를 쓰는 동안에는 워치에서 끝내거나 시간이 다 돼도 화면을 닫지 않는다. 돌려주는 것을 부르면 미룬 것을 한다. */
  hold(): () => void {
    this.held = true
    return () => {
      this.held = false
      const { waiting } = this
      this.waiting = []
      if (waiting.length > 0) void this.receive(waiting)
      void this.endIfOver()
    }
  }

  private receive(batches: WatchBatch[]): Promise<void> {
    const result = this.receiving.then(async () => {
      for (const batch of batches) await this.take(batch)
      this.update()
    })
    this.receiving = result.catch(() => {})
    return result
  }

  private async take(batch: WatchBatch): Promise<void> {
    this.accept(await this.store.fromWatch(batch))
    const end = batch.events.find((e) => e.type === 'end')
    if (!end) return
    if (this.store.active?.id === batch.workout.id) {
      if (this.held) {
        this.waiting = [{ ...batch, events: [end] }]
        return
      }
      const record = await this.store.finishWorkout(new Date(Math.min(end.at, this.now().getTime(), this.store.active.overAt ?? Infinity)))
      if (record === 'unsaved') return
      this.onEnd(record)
    }
    this.accept([end.id])
  }

  /** 시간이 다 된 러닝과 따로 하는 유산소를 그 시각으로 끝낸다. 저장하지 못했으면 저장된 뒤에 다시 온다. */
  private async endIfOver(): Promise<void> {
    const at = this.store.active && endsBy(this.store.active)
    if (at == null || this.held || this.ending) return
    this.ending = true
    const record = await this.store.finishWorkout(new Date(at)).finally(() => { this.ending = false })
    if (record !== 'unsaved') this.onEnd(record)
  }

  private accept(ids: string[]): void {
    this.acked = [...this.acked.filter((id) => !ids.includes(id)), ...ids].slice(-KEPT)
  }

  private changeStatus(status: WatchStatus): void {
    this.status = status
    if (this.store.active && status.recording && status.reachable) this.used = true
    this.update()
    for (const fn of this.listeners) fn()
  }

  private update(): void {
    const { active, state, records, today } = this.store
    const started = active !== null && active.id !== this.workoutId
    if (active?.id !== this.workoutId) this.used = false
    this.workoutId = active?.id
    const body = { workout: active ? workoutForWatch(active) : null, idle: idleOf(state, records, today), acked: this.acked }
    const text = JSON.stringify(body)
    if (text !== this.sent) {
      this.sent = text
      this.seq = Math.max(this.seq + 1, this.now().getTime())
      void this.native.sendWatch(JSON.stringify({ seq: this.seq, ...body })).catch(() => {})
    }
    const over = active?.overAt !== undefined
    if (started || (active && this.over && !over)) this.restart()
    this.over = over
    this.setAlarm()
    void this.endIfOver()
  }

  /** 워치가 재고 있으면 워치가 진동한다. 없거나 끊겼으면 폰이 알린다. */
  private setAlarm(): void {
    const { active, state } = this.store
    const timer = active?.timer
    const exercise = timer && active.exercises.find((e) => e.sets.some((s) => s.id === timer.setId))?.exercise
    this.alarmFor('timer', active && timer && exercise && timer.pausedAt === undefined ? endings(active, timer) : [])
    // 버티는 운동 뒤에는 쉰다. 폰이 잠겨 있으면 그때 예약할 수 없으므로 미리 한다.
    const then = active && timer && exercise?.load === 'time' ? finishTimer(active, timer.endsAt) : active
    // 재고 있는 운동이 끝나는 것은 쉬는 시간 알림을 꺼도 알린다.
    this.alarmFor('rest', then?.rest && (state.restAlarm ?? true) ? [{ endsAt: then.rest.endsAt, body: nextText(then) }] : [])
  }

  private alarmFor(kind: 'rest' | 'timer', list: Alarm[]): void {
    const next = this.link === 'on' ? [] : list
    const before = this.alarms[kind]
    if (before && isSame(before, next)) return
    this.alarms[kind] = next
    const now = this.now().getTime()
    // 구간이 저절로 넘어갔다. 남은 알림은 이미 맞게 걸려 있고, 막 울리는 것도 지우지 않는다.
    if (before && next.length > 0 && isSame(before.filter((a) => a.endsAt > now), next)) return
    // 시간이 다 되면 바로 완료로 바뀐다. 그때 막 울리는 알림을 지우지 않는다.
    const last = before?.at(-1)?.endsAt
    if (next.length === 0 && last && (kind === 'timer' || this.store.active) && now >= last && now < last + 5000) return
    const [first, ...then] = next
    void this.native.setAlarm(kind, first?.endsAt ?? null, first?.body ?? '', then).catch(() => {})
  }
}

const isSame = (a: Alarm[], b: Alarm[]) => JSON.stringify(a) === JSON.stringify(b)

/** 재고 있는 것과, 저절로 이어지는 구간들이 끝날 때 알릴 것. */
function endings(a: Active, timer: Timer): Alarm[] {
  const { exercise, sets } = a.exercises.find((e) => e.sets.some((s) => s.id === timer.setId))!
  const following = exercise.load === 'cardio' ? sets.filter((s) => !s.done && s.id !== timer.setId) : []
  let { endsAt } = timer
  const list = following.map((s): Alarm => {
    const alarm = { endsAt, body: nextSection(s) }
    endsAt += s.reps * 1000
    return alarm
  })
  return [...list, { endsAt, body: `${exercise.name} 완료` }]
}
