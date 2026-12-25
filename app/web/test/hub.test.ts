import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { hubSummary } from '../src/domain/hubSummary.ts'
import type { AppState, RecordFile } from '../src/domain/types.ts'
import { completeSet, setNumbers } from '../src/domain/workout.ts'
import { HubLink } from '../src/hub.ts'
import type { HubNative, HubReply, HubSent, Native } from '../src/native.ts'
import { Store } from '../src/store.ts'

const seed: AppState = JSON.parse(readFileSync(new URL('../src/seed.json', import.meta.url), 'utf8'))
const routine = seed.routines[0]
let clock = new Date(2026, 11, 24, 19, 0)

/** 폰과 Life Hub를 함께 흉내 낸다. */
class Fake implements Native, HubNative {
  files: Record<string, string> = {}
  full = false
  async readAll() { return Object.fromEntries(Object.entries(this.files).map(([k, v]) => [k, JSON.parse(v)])) }
  async write(name: string, value: unknown) { const text = JSON.stringify(value); await null; if (this.full) throw new Error('자리가 없음'); this.files[name] = text }
  async remove(name: string) { await null; if (this.full) throw new Error('자리가 없음'); delete this.files[name] }
  async setAside(name: string) { delete this.files[name] }
  async askForAlarm() {}
  async setAlarm() {}
  async renewal() { return null }
  async share() {}
  async savePhoto() { return 'saved' as const }
  async openSettings() {}

  connected = true
  login = true
  offline = false
  expired = false
  sent: HubSent | null = null
  version = 0
  doc: ReturnType<typeof hubSummary> | undefined
  approved: object[] = []
  calls: string[] = []
  posts: { path: string; body: unknown; saved: string | undefined }[] = []
  async hubOpen() { return { connected: this.connected, sent: this.sent } }
  async hubConnect() { if (this.login) this.connected = true; return this.login }
  async hubDisconnect() { this.connected = false; this.sent = null }
  async hubSent(sent: HubSent) { this.sent = sent }
  async hubRequest(method: string, path: string, body?: unknown, version?: number): Promise<HubReply> {
    await null
    this.calls.push(`${method} ${path}`)
    if (this.offline) throw new Error('연결되지 않음')
    if (this.expired) return { status: 401, text: '{}' }
    const reply = (status: number, value: unknown) => ({ status, text: JSON.stringify(value) })
    if (method === 'GET') return reply(200, { candidates: this.approved })
    if (method === 'POST') { this.posts.push({ path, body, saved: this.files.state }); this.approved = []; return reply(200, {}) }
    if (version !== this.version) return reply(412, { current: this.version ? { version: this.version } : null })
    this.doc = JSON.parse(JSON.stringify(body))
    return reply(200, { version: ++this.version })
  }
  get puts() { return this.calls.filter((c) => c.startsWith('PUT')).length }
}
async function open(fake = new Fake()) {
  const store = await Store.open(fake, () => clock, structuredClone(seed))
  const hub = new HubLink(store, fake, () => clock)
  await hub.open()
  return { fake, store, hub }
}
function doSet(store: Store) {
  const a = store.active!
  const { id, weight, reps } = a.exercises[a.current].sets.find((s) => !s.done)!
  store.updateActive(completeSet(setNumbers(a, id, { weight: weight ?? 10, reps }), id, clock.getTime()))
}
const settled = async (hub: HubLink) => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); await hub.sync() }
const planFor = (weight: number) => {
  const { exerciseId } = routine.items[1]
  const { name, load } = seed.exercises.find((e) => e.id === exerciseId)!
  const line = { exercise_id: exerciseId, name, load, sets: [{ weight, reps: 12 }], rest: 90 }
  return { key: 'claude:mcp-abc', approved_at: '2026-12-24T09:00:00Z', final_candidate: null, candidate: { payload: { routine_id: routine.id, routine_name: routine.name, before: [line], exercises: [line] } } }
}

test('운동을 끝내면 시키지 않아도 기록을 보낸다. 세트마다 보내지는 않는다', async () => {
  const { fake, store, hub } = await open()
  assert.equal(fake.puts, 1)
  store.startWorkout(routine.id)
  doSet(store)
  await settled(hub)
  assert.equal(fake.puts, 1)
  store.updateActive({ ...store.active!, memos: [{ id: 'm', exerciseId: 'x', name: '가상', afterSet: 1, weight: 10, reps: 10, text: '무릎이 당겨요' }] })
  await store.finishWorkout()
  await settled(hub)
  assert.equal(fake.doc!.records.length, 1)
  const [record] = fake.doc!.records
  assert.equal(record.memos[0].text, '무릎이 당겨요')
  assert.equal(record.exercises[0].sets.length, 1)
  assert.ok(record.planned!.length > 1, '하지 않은 운동도 알 수 있다')
  assert.equal(hub.unsent, 0)
  assert.ok(!JSON.stringify(fake.doc).includes('"id":"m"'), '내부 번호는 보내지 않는다')
})

test('바뀐 것이 없으면 다시 보내지 않고, 지금 보내기를 누르면 보낸다', async () => {
  const { fake, hub } = await open()
  await hub.sync()
  assert.equal(fake.puts, 1)
  await hub.send()
  assert.equal(fake.puts, 2)
})

test('승인된 계획은 폰에 저장된 뒤에만 받았다고 알린다', async () => {
  const { fake, store, hub } = await open()
  fake.approved = [planFor(77)]
  fake.full = true
  await hub.sync()
  assert.equal(fake.posts.length, 0)
  assert.equal(hub.failed, true)
  fake.full = false
  await store.retry()
  await hub.sync()
  assert.equal(hub.failed, false)
  assert.equal(fake.posts.length, 1)
  assert.deepEqual(fake.posts[0].body, { key: 'claude:mcp-abc', entity_type: 'workout_plan', entity_id: 'lh-mcp-abc' })
  assert.match(fake.posts[0].saved!, /lh-mcp-abc/)
  assert.equal(store.state.routines[0].items[0].weight, 77)
  assert.equal(store.state.plans.filter((p) => p.id === 'lh-mcp-abc').length, 1)
  assert.equal(fake.doc!.routines[0].items[0].sets[0].weight, 77, '바뀐 루틴을 다시 보낸다')
})

test('승인된 러닝 목표도 폰에 저장된 뒤에 받았다고 알리고, 지금 목표를 다시 보낸다', async () => {
  const { fake, store, hub } = await open()
  const payload = { sections: [{ name: '걷기', seconds: 300, speed: 5 }, { name: '달리기', seconds: 1200, speed: 8 }], note: '조금 늘렸어요.' }
  fake.approved = [{ key: 'claude:mcp-run', approved_at: '2026-12-24T09:00:00Z', final_candidate: null, candidate: { candidate_type: 'run_plan', payload } } as never]
  await hub.sync()
  assert.deepEqual(fake.posts.map((p) => p.body), [{ key: 'claude:mcp-run', entity_type: 'run_plan', entity_id: 'lh-mcp-run' }])
  assert.match(fake.posts[0].saved!, /lh-mcp-run/)
  assert.equal(store.state.runPlans!.length, 1)
  assert.deepEqual(fake.doc!.run, { goal: payload })
})

test('운동 중에 온 계획은 하던 운동을 바꾸지 않고, 끝낸 뒤에도 남아 다음에 쓴다', async () => {
  const { fake, store, hub } = await open()
  store.startWorkout(routine.id)
  doSet(store)
  const before = store.active
  fake.approved = [planFor(77)]
  await hub.sync()
  assert.equal(store.active, before)
  await store.finishWorkout()
  await settled(hub)
  assert.ok(!store.state.usedPlanIds.includes('lh-mcp-abc'))
  assert.equal(fake.doc!.routines[0].items[0].sets[0].weight, 77)
})

test('끊겨 있던 동안의 기록은 남아 있다가 다시 보낸다', async () => {
  const { fake, store, hub } = await open()
  fake.offline = true
  store.startWorkout(routine.id)
  doSet(store)
  await store.finishWorkout()
  await settled(hub)
  assert.deepEqual([hub.connected, hub.failed, hub.unsent], [true, true, 1])
  fake.offline = false
  const again = await open(fake)
  assert.deepEqual([again.hub.failed, again.hub.unsent, fake.doc!.records.length], [false, 0, 1])
})

test('Life Hub의 버전이 앞서 있으면 그 위에 한 번 더 올린다', async () => {
  const fake = new Fake()
  fake.version = 7
  const { hub } = await open(fake)
  assert.equal(fake.version, 8)
  assert.equal(hub.sent!.version, 8)
})

test('연결이 만료되면 연결 전으로 돌아가고 운동은 그대로 된다', async () => {
  const { fake, store, hub } = await open()
  fake.expired = true
  await hub.send()
  assert.equal(hub.connected, false)
  store.startWorkout(routine.id)
  doSet(store)
  assert.ok(await store.finishWorkout())
  const calls = fake.calls.length
  await settled(hub)
  assert.equal(fake.calls.length, calls)
})

test('로그인을 닫으면 연결 전 그대로이고, 연결하면 바로 보낸다', async () => {
  const fake = new Fake()
  Object.assign(fake, { connected: false, login: false })
  const { hub } = await open(fake)
  await hub.connect()
  assert.deepEqual([hub.connected, hub.busy, fake.calls.length], [false, false, 0])
  fake.login = true
  await hub.connect()
  assert.deepEqual([hub.connected, hub.busy, fake.puts], [true, false, 1])
  await hub.disconnect()
  assert.deepEqual([hub.connected, hub.sent], [false, null])
})

const record = (id: string, date: string): RecordFile => ({
  id, kind: 'routine', routineId: routine.id, routineName: routine.name, date, startedAt: `${date}T10:00:00Z`, endedAt: `${date}T11:00:00Z`, gym: '가상', memos: [],
  exercises: [{ exerciseId: routine.items[1].exerciseId, name: '가상', load: 'weight', sets: [{ id: 's-1', weight: 33, reps: 9 }] }], watchEvents: ['w-1'],
})

test('요약에는 최근 56일만, 앱이 다음에 띄울 숫자로 넣는다', () => {
  const records = [record('b', '2026-12-20'), record('a', '2026-10-30'), record('old', '2026-10-29')]
  const summary = hubSummary(seed, records, '2026-12-24')
  assert.deepEqual(summary.records.map((r) => r.id), ['a', 'b'])
  assert.equal(summary.routines[0].items[1].sets[0].weight, 33)
  assert.equal(summary.next.length, 7)
  assert.equal(summary.next[0].date, '2026-12-24')
  const text = JSON.stringify(summary)
  assert.ok(!text.includes('s-1') && !text.includes('w-1'))
})

test('너무 크면 오래된 기록부터 뺀다', () => {
  const records = Array.from({ length: 28 }, (_, i) => record(`r${i}`, `2026-12-${String(i + 1).padStart(2, '0')}`)).slice(0, 23)
  const all = JSON.stringify(hubSummary(seed, records, '2026-12-24')).length
  const cut = hubSummary(seed, records, '2026-12-24', all - 500)
  assert.ok(cut.records.length < 23 && cut.records.length > 0)
  assert.equal(cut.records.at(-1)!.id, 'r22')
})
