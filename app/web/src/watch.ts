// 폰의 운동을 워치에 보내고, 워치에서 한 것을 받아 저장한다. 다 쉬었을 때 누가 알릴지도 정한다.
import { nextText } from './domain/text.ts'
import type { RecordFile } from './domain/types.ts'
import { idleOf, workoutForWatch, type WatchBatch } from './domain/watch.ts'
import { finishTimer } from './domain/workout.ts'
import type { Native, WatchNative, WatchStatus } from './native.ts'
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
  private alarms: { [kind in 'rest' | 'timer']?: { endsAt: number | null; body: string } } = {}
  private receiving: Promise<unknown> = Promise.resolve()
  private held = false
  private waiting: WatchBatch[] = []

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
    void this.native.startWatch(this.store.active?.kind ?? 'strength').catch(() => {})
  }

  /** 메모를 쓰는 동안에는 워치에서 끝내도 화면을 닫지 않는다. 돌려주는 것을 부르면 미룬 것을 한다. */
  hold(): () => void {
    this.held = true
    return () => {
      this.held = false
      const { waiting } = this
      this.waiting = []
      if (waiting.length > 0) void this.receive(waiting)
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
      const record = await this.store.finishWorkout(new Date(Math.min(end.at, this.now().getTime())))
      if (record === 'unsaved') return
      this.onEnd(record)
    }
    this.accept([end.id])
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
    if (started) this.restart()
    this.setAlarm()
  }

  /** 워치가 재고 있으면 워치가 진동한다. 없거나 끊겼으면 폰이 알린다. */
  private setAlarm(): void {
    const { active, state } = this.store
    const timer = active?.timer
    const exercise = timer && active.exercises.find((e) => e.sets.some((s) => s.id === timer.setId))?.exercise
    this.alarmFor('timer', timer?.endsAt, exercise ? `${exercise.name} 완료` : '')
    // 버티는 운동 뒤에는 쉰다. 폰이 잠겨 있으면 그때 예약할 수 없으므로 미리 한다.
    const then = active && timer && exercise?.load === 'time' ? finishTimer(active, timer.endsAt) : active
    // 재고 있는 운동이 끝나는 것은 쉬는 시간 알림을 꺼도 알린다.
    this.alarmFor('rest', (state.restAlarm ?? true) ? then?.rest?.endsAt : undefined, then ? nextText(then) : '')
  }

  private alarmFor(kind: 'rest' | 'timer', at: number | undefined, text: string): void {
    const endsAt = (this.link !== 'on' && at) || null
    const body = endsAt ? text : ''
    const before = this.alarms[kind]
    if (before && before.endsAt === endsAt && before.body === body) return
    this.alarms[kind] = { endsAt, body }
    // 시간이 다 되면 바로 완료로 바뀐다. 그때 막 울리는 알림을 지우지 않는다.
    const now = this.now().getTime()
    if (endsAt === null && before?.endsAt && this.store.active && now >= before.endsAt && now < before.endsAt + 5000) return
    void this.native.setAlarm(kind, endsAt, body).catch(() => {})
  }
}
