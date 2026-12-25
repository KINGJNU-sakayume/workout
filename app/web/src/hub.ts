// Life Hub와 주고받는 순서. 무엇이 실패해도 운동과 저장은 막지 않는다.
import { applyPlans, readApproved, RUN_PLAN } from './domain/hubPlan.ts'
import { hubSummary, recentRecords } from './domain/hubSummary.ts'
import type { HubNative, HubReply, HubSent } from './native.ts'
import type { Store } from './store.ts'

/** 루틴을 고치는 동안에는 잠깐 모았다가 한 번에 보낸다. */
const SETTLE = 3000

class Disconnected extends Error {}

/** 같은 내용인지 보는 데만 쓴다(FNV-1a). */
function printOf(text: string): string {
  let hash = 0xcbf29ce484222325n
  for (const byte of new TextEncoder().encode(text)) hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n)
  return hash.toString(16)
}

export class HubLink {
  connected = false
  /** 연결하거나 사람이 시킨 전송을 하는 중. */
  busy = false
  /** 마지막 전송이 실패했다. */
  failed = false
  sent: HubSent | null = null

  private readonly store: Store
  private readonly native: HubNative
  private readonly now: () => Date
  private readonly listeners = new Set<() => void>()
  private running: Promise<void> | undefined
  private again = false
  private timer: ReturnType<typeof setTimeout> | undefined
  private seen: Pick<Store, 'state' | 'records'>

  constructor(store: Store, native: HubNative, now: () => Date) {
    this.store = store
    this.native = native
    this.now = now
    this.seen = { state: store.state, records: store.records }
    store.subscribe(() => this.watchStore())
  }

  async open(): Promise<void> {
    const { connected, sent } = await this.native.hubOpen()
    this.connected = connected
    this.sent = sent
    this.changed()
    await this.sync()
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  /** 아직 보내지 못한 기록의 수. */
  get unsent(): number {
    const sent = new Set(this.sent?.recordIds)
    return recentRecords(this.store.records, this.store.today).filter((r) => !sent.has(r.id)).length
  }

  /** 처음 보내기까지 끝난 뒤에 연결된 모습을 보여준다. */
  async connect(): Promise<void> {
    await this.byHand(async () => {
      if (!await this.native.hubConnect()) return
      this.connected = true
      await this.sync()
    })
  }

  async send(): Promise<void> {
    await this.byHand(() => this.sync(true))
  }

  /** 폰의 기록과 이미 바꾼 루틴은 그대로 있는다. */
  async disconnect(): Promise<void> {
    await this.byHand(async () => {
      await this.native.hubDisconnect()
      this.lost()
    })
  }

  /** 앞의 것이 끝나지 않았으면 끝난 뒤 한 번 더 한다. */
  sync(force = false): Promise<void> {
    clearTimeout(this.timer)
    if (!this.connected) return Promise.resolve()
    if (this.running) {
      this.again = true
      return this.running
    }
    return this.running = this.run(force).finally(() => { this.running = undefined })
  }

  private async run(force: boolean): Promise<void> {
    do {
      this.again = false
      try {
        if (!await this.store.stateSaved()) throw new Error('폰에 아직 저장하지 못함')
        // 운동을 끝내고 바로 폰을 잠가도 기록은 먼저 간다.
        await this.put(force)
        await this.receive()
        await this.put(false)
        this.failed = false
      } catch (error) {
        if (error instanceof Disconnected) this.lost()
        else this.failed = true
      }
      force = false
    } while (this.again && this.connected && !this.failed)
    this.changed()
  }

  /** 승인된 계획을 루틴이나 러닝 목표에 넣는다. 폰에 저장된 뒤에만 받았다고 알린다. */
  private async receive(): Promise<void> {
    const body = this.expect(await this.native.hubRequest('GET', '/candidates?status=approved'), 200)
    const approved = readApproved(body)
    if (approved.length === 0) return
    let results: ReturnType<typeof applyPlans>['results'] = []
    this.store.edit((state) => {
      const applied = applyPlans(state, approved)
      results = applied.results
      return applied.state
    })
    if (!await this.store.stateSaved()) throw new Error('루틴을 폰에 저장하지 못함')
    for (const { key, planId, result } of results) {
      if (result === 'applied') this.expect(await this.native.hubRequest('POST', '/receipts', { key, entity_type: approved.find((one) => one.key === key)?.type === RUN_PLAN ? RUN_PLAN : 'workout_plan', entity_id: planId }), 200)
      if (result === 'gone') this.expect(await this.native.hubRequest('POST', '/rejections', { key }), 200)
    }
  }

  private async put(force: boolean): Promise<void> {
    const { store } = this
    const summary = hubSummary(store.state, store.records, store.today)
    const print = printOf(JSON.stringify(summary))
    if (!force && print === this.sent?.print) return
    const at = this.now()
    const doc = { ...summary, exportedAt: at.toISOString() }
    const send = (version: number) => this.native.hubRequest('PUT', '/sync', doc, version)
    let reply = await send(this.sent?.version ?? 0)
    if (reply.status === 412) {
      // 폰 하나만 쓰므로 합치지 않는다. 지금 버전 위에 다시 올린다.
      const { current } = JSON.parse(reply.text) as { current: { version: number } | null }
      reply = await send(current?.version ?? 0)
    }
    const { version } = this.expect(reply, 200) as { version: number }
    this.sent = { at: at.getTime(), version, print, recordIds: summary.records.map((r) => r.id) }
    await this.native.hubSent(this.sent)
    this.changed()
  }

  private expect(reply: HubReply, status: number): unknown {
    if (reply.status === 401) throw new Disconnected()
    if (reply.status !== status) throw new Error(`Life Hub ${reply.status}`)
    return JSON.parse(reply.text)
  }

  /** 운동 중의 체크로는 보내지 않는다. 기록이 생기면 바로, 루틴을 고치면 잠깐 뒤에 보낸다. */
  private watchStore(): void {
    const { state, records } = this.store
    const { seen } = this
    this.seen = { state, records }
    if (!this.connected || (state === seen.state && records === seen.records)) return
    if (records !== seen.records) return void this.sync()
    clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.sync(), SETTLE)
  }

  private lost(): void {
    this.connected = false
    this.failed = false
    this.sent = null
    clearTimeout(this.timer)
  }

  private async byHand(work: () => Promise<void>): Promise<void> {
    if (this.busy) return
    this.busy = true
    this.changed()
    try { await work() } catch { /* 버튼을 다시 누르면 된다 */ }
    this.busy = false
    this.changed()
  }

  private changed(): void {
    for (const fn of this.listeners) fn()
  }
}
