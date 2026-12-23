import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import type { AppState } from '../src/domain/types.ts'
import { completeSet } from '../src/domain/workout.ts'
import type { Native } from '../src/native.ts'
import { Store } from '../src/store.ts'

const seed: AppState = JSON.parse(readFileSync(new URL('../src/seed.json', import.meta.url), 'utf8'))

/** 메모리에 쓰는 폰. allowed번 뒤의 쓰기와 지우기는 실패한다. */
class FakePhone implements Native {
  files: Record<string, string> = {}
  allowed = Infinity
  private use() { if (this.allowed-- <= 0) throw new Error('저장 공간이 없음') }
  async readAll() { return Object.fromEntries(Object.entries(this.files).map(([k, v]) => [k, JSON.parse(v)])) }
  async write(name: string, value: unknown) { const text = JSON.stringify(value); await null; this.use(); this.files[name] = text }
  async remove(name: string) { await null; this.use(); delete this.files[name] }
  async askForAlarm() {}
  async setRestAlarm() {}
  async share() {}
  async savePhoto() { return 'saved' as const }
  async openSettings() {}
}
let clock = new Date(2026, 11, 24, 19, 0)
const open = (phone: FakePhone) => Store.open(phone, () => clock, structuredClone(seed))
const at = (day: number, hour: number, minute = 0) => { clock = new Date(2026, 11, day, hour, minute) }

async function working(): Promise<{ phone: FakePhone; store: Store }> {
  at(24, 19)
  const phone = new FakePhone()
  const store = await open(phone)
  store.startWorkout('routine-1')
  return { phone, store }
}
function doSet(store: Store): string {
  const a = store.active!
  const id = a.exercises[a.current].sets.find((s) => !s.done)!.id
  store.updateActive(completeSet(a, id, clock.getTime()))
  return id
}
const recordNames = (phone: FakePhone) => Object.keys(phone.files).filter((n) => n.startsWith('records/'))
const savedState = (phone: FakePhone): AppState => JSON.parse(phone.files.state)

test('처음 열면 처음 데이터를 넣고, 다음에는 저장한 것을 쓴다', async () => {
  const phone = new FakePhone()
  const store = await open(phone)
  assert.equal(store.active, null)
  store.changeToday({ kind: 'rest' })
  await store.retry()
  const again = await open(phone)
  assert.deepEqual(Object.values(again.state.schedule.overrides), [{ kind: 'rest' }])
})

test('세트를 마친 뒤 앱이 꺼져도 체크와 쉬는 시간이 그대로다', async () => {
  const { phone, store } = await working()
  doSet(store)
  await store.retry()
  const again = await open(phone)
  assert.equal(again.active!.exercises[0].sets[0].done, true)
  assert.equal(again.active!.rest!.endsAt, clock.getTime() + 90_000)
})

test('저장하지 못한 세트를 알려 주고, 다시 저장되면 지운다', async () => {
  const { phone, store } = await working()
  await store.retry()
  phone.allowed = 0
  const first = doSet(store)
  assert.equal(store.unsaved.size, 0) // 저장하는 중에는 아직 알리지 않는다
  await store.retry()
  assert.deepEqual([...store.unsaved], [first])
  const second = doSet(store)
  await store.retry()
  assert.deepEqual([...store.unsaved], [first, second])
  phone.allowed = Infinity
  await store.retry()
  assert.equal(store.unsaved.size, 0)
  assert.equal((await open(phone)).active!.exercises[0].sets.filter((s) => s.done).length, 2)
})

test('실패한 저장은 가만히 둬도 뒤에서 다시 한다', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { phone, store } = await working()
  await store.retry()
  phone.allowed = 0
  doSet(store)
  await store.retry()
  phone.allowed = Infinity
  t.mock.timers.tick(5000)
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(store.unsaved.size, 0)
})

for (const steps of [0, 1, 2, 3]) {
  test(`끝내기를 ${steps}단계까지 하고 꺼져도 기록은 하나, 차례는 한 칸이다`, async () => {
    const { phone, store } = await working()
    doSet(store)
    await store.retry()
    phone.allowed = steps
    assert.ok(store.finishWorkout())
    await store.retry()
    phone.allowed = Infinity
    let again = await open(phone)
    // 기록을 쓰기 전에 꺼졌으면 하던 운동으로 돌아오고, 다시 끝낼 수 있다.
    assert.equal(again.active !== null, steps === 0)
    if (again.active) again.finishWorkout()
    await again.retry()
    again = await open(phone)
    assert.equal(again.active, null)
    assert.equal(recordNames(phone).length, 1)
    assert.equal(again.records.length, 1)
    assert.equal(again.state.schedule.nextSlotId, 'slot-2')
  })
}

test('자정을 넘겨 끝내면 기록은 시작한 날이고 차례는 한 칸 간다', async () => {
  const { phone, store } = await working()
  at(25, 0, 20)
  doSet(store)
  assert.equal(store.finishWorkout()!.date, '2026-12-24')
  await store.retry()
  assert.equal(savedState(phone).schedule.nextSlotId, 'slot-2')
})

test('쓴 계획은 다음에 다시 쓰지 않는다', async () => {
  at(24, 19)
  const phone = new FakePhone()
  const plans = [{ id: 'p', routineId: 'routine-1', approvedAt: '2026-12-24T00:00:00Z', routineExerciseIds: ['chest-press'],
    exercises: [{ exerciseId: 'chest-press', sets: [{ weight: 40, reps: 10 }] }] }]
  const store = await Store.open(phone, () => clock, { ...structuredClone(seed), plans })
  store.startWorkout('routine-1')
  doSet(store)
  store.finishWorkout()
  await store.retry()
  assert.deepEqual(savedState(phone).usedPlanIds, ['p'])
})

test('세트도 메모도 없이 끝내면 아무것도 남지 않는다', async () => {
  const { phone, store } = await working()
  assert.equal(store.finishWorkout(), null)
  await store.retry()
  assert.deepEqual(Object.keys(phone.files), ['state'])
  assert.equal(savedState(phone).schedule.nextSlotId, 'slot-1')
})

test('메모만 남기고 끝내면 기록은 남지만 마친 것은 아니다', async () => {
  const { phone, store } = await working()
  assert.equal(await store.saveMemo('어깨가 뻐근해요'), true)
  store.finishWorkout()
  await store.retry()
  assert.equal(recordNames(phone).length, 1)
  assert.equal(savedState(phone).schedule.nextSlotId, 'slot-1')
})

test('메모를 저장하지 못하면 알려 주고, 다시 하면 하나만 남는다', async () => {
  const { phone, store } = await working()
  await store.retry()
  phone.allowed = 0
  assert.equal(await store.saveMemo('무릎이 당겨요'), false)
  assert.equal(store.active!.memos.length, 0)
  phone.allowed = Infinity
  assert.equal(await store.saveMemo('무릎이 당겨요'), true)
  assert.equal((await open(phone)).active!.memos.length, 1)
})

test('메모를 저장하는 사이에 마친 세트도 남는다', async () => {
  const { phone, store } = await working()
  const saving = store.saveMemo('무릎이 당겨요')
  doSet(store)
  assert.equal(await saving, true)
  await store.retry()
  const again = await open(phone)
  assert.deepEqual([again.active!.memos.length, again.active!.exercises[0].sets[0].done], [1, true])
})

test('러닝 했어요는 하루에 한 번만 센다', async () => {
  const { phone, store } = await working()
  store.state.schedule.nextSlotId = 'slot-2'
  store.markRunDone()
  store.markRunDone()
  await store.retry()
  assert.equal(recordNames(phone).length, 1)
  assert.equal(savedState(phone).schedule.nextSlotId, 'slot-3')
})

test('바뀌면 화면에 알린다', async () => {
  const { store } = await working()
  let calls = 0
  const stop = store.subscribe(() => calls++)
  doSet(store)
  assert.equal(calls, 1)
  stop()
  doSet(store)
  assert.equal(calls, 1)
})
