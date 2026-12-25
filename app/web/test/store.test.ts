import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import type { AppState, RecordFile } from '../src/domain/types.ts'
import { todayView } from '../src/domain/today.ts'
import { renameRoutine, setItem } from '../src/domain/edit.ts'
import { applyPlans } from '../src/domain/hubPlan.ts'
import { addSet, completeSet, READY, removeSet, setNumbers, startTimer } from '../src/domain/workout.ts'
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
  aside: string[] = []
  async setAside(name: string) { this.aside.push(name); delete this.files[name] }
  async askForAlarm() {}
  async setAlarm() {}
  async renewal() { return null }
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
  const { id, weight, reps } = a.exercises[a.current].sets.find((s) => !s.done)!
  store.updateActive(completeSet(setNumbers(a, id, { weight: weight ?? 10, reps }), id, clock.getTime()))
  return id
}
/** 실내 달리기를 시작해 `minutes`분 뒤에 마친다. */
function runFor(store: Store, minutes: number, speed = 9): void {
  const a = store.active!
  const { id } = a.exercises[0].sets[0]
  store.updateActive(startTimer(setNumbers(a, id, { weight: null, reps: minutes * 60, speed }), id, clock.getTime()))
  clock = new Date(clock.getTime() + READY + minutes * 60_000)
  store.settleTimer()
}
async function finished(store: Store): Promise<RecordFile> {
  const record = await store.finishWorkout()
  assert.ok(record && record !== 'unsaved')
  return record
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
    assert.ok(await store.finishWorkout())
    await store.retry()
    phone.allowed = Infinity
    let again = await open(phone)
    // 기록을 쓰기 전에 꺼졌으면 하던 운동으로 돌아오고, 다시 끝낼 수 있다.
    assert.equal(again.active !== null, steps === 0)
    if (again.active) await again.finishWorkout()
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
  assert.equal(await finished(store).then((r) => r.date), '2026-12-24')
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
  await store.finishWorkout()
  await store.retry()
  assert.deepEqual(savedState(phone).usedPlanIds, ['p'])
})

test('세트도 메모도 없이 끝내면 아무것도 남지 않는다', async () => {
  const { phone, store } = await working()
  assert.equal(await store.finishWorkout(), null)
  await store.retry()
  assert.deepEqual(Object.keys(phone.files), ['state'])
  assert.equal(savedState(phone).schedule.nextSlotId, 'slot-1')
})

test('메모만 남기고 끝내면 기록은 남지만 마친 것은 아니다', async () => {
  const { phone, store } = await working()
  assert.equal(await store.saveMemo('어깨가 뻐근해요'), true)
  await store.finishWorkout()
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

test('저장하지 못한 세트가 있으면 끝내지 않고, 저장된 뒤에는 끝낸다', async () => {
  const { phone, store } = await working()
  doSet(store)
  await store.retry()
  phone.allowed = 0
  doSet(store) // 실패가 알려지기 전에 바로 끝내도 막는다
  assert.equal(await store.finishWorkout(), 'unsaved')
  assert.equal(store.active!.exercises[0].sets.filter((s) => s.done).length, 2)
  assert.equal(store.unsaved.size, 1)
  phone.allowed = Infinity
  assert.equal((await finished(store)).exercises[0].sets.length, 2)
})

test('끝내기를 두 번 눌러도 기록은 하나다', async () => {
  const { phone, store } = await working()
  doSet(store)
  const [a, b] = await Promise.all([store.finishWorkout(), store.finishWorkout()])
  assert.equal(a, b)
  await store.retry()
  assert.equal(recordNames(phone).length, 1)
})

test('메모만 남긴 날에는 쓴 계획으로 세지 않는다', async () => {
  at(24, 19)
  const phone = new FakePhone()
  const plans = [{ id: 'p', routineId: 'routine-1', approvedAt: '2026-12-24T00:00:00Z', routineExerciseIds: [], exercises: [] }]
  const store = await Store.open(phone, () => clock, { ...structuredClone(seed), plans })
  store.startWorkout('routine-1')
  await store.saveMemo('오늘은 쉴래요')
  await store.finishWorkout()
  await store.retry()
  assert.deepEqual(savedState(phone).usedPlanIds, [])
})

test('모양이 다른 파일은 따로 남기고 나머지로 연다', async () => {
  const { phone, store } = await working()
  doSet(store)
  await store.finishWorkout()
  await store.retry()
  phone.files['records/bad'] = '{}'
  phone.files.active = JSON.stringify({ id: 'x', exercises: [] })
  const again = await open(phone)
  assert.deepEqual(phone.aside.sort(), ['active', 'records/bad'])
  assert.equal(again.active, null)
  assert.equal(again.records.length, 1)
})

for (const broken of ['{}', undefined]) {
  test(`루틴 파일이 ${broken ? '모양이 다르면' : '없어지면'} 지난번에 연 것으로 돌리고 차례는 기록으로 맞춘다`, async () => {
    const { phone, store } = await working()
    store.state = { ...store.state, routines: store.state.routines.map((r) => ({ ...r, name: `내 ${r.id}` })) }
    store.changeToday({ kind: 'routine', routineId: 'routine-1' })
    await store.retry()
    const second = await open(phone)
    await second.retry()
    doSet(second)
    await second.finishWorkout()
    await second.retry()
    if (broken) phone.files.state = broken
    else delete phone.files.state
    const again = await open(phone)
    assert.equal(again.state.routines[0].name, '내 routine-1')
    assert.equal(again.state.schedule.nextSlotId, 'slot-2')
  })
}

test('러닝 기록만 쓰고 꺼졌으면 다시 열 때 차례를 넘긴다', async () => {
  at(24, 19)
  const phone = new FakePhone()
  const store = await open(phone)
  store.changeToday({ kind: 'run' })
  store.state.schedule.nextSlotId = 'slot-2'
  store.changeToday({ kind: 'run' })
  await store.retry()
  store.startRun()
  runFor(store, 30)
  await store.retry()
  phone.allowed = 1
  await store.finishWorkout()
  phone.allowed = Infinity
  assert.equal((await open(phone)).state.schedule.nextSlotId, 'slot-3')
})

test('운동이 없는 루틴은 시작하지 않는다', async () => {
  const store = await open(new FakePhone())
  store.state = { ...store.state, routines: [{ id: 'empty', name: '빈 것', items: [] }] }
  store.startWorkout('empty')
  assert.equal(store.active, null)
})

/** 어제 상체를 하고 오늘 차례가 러닝인 폰. */
async function runDay(): Promise<{ phone: FakePhone; store: Store }> {
  at(23, 19)
  const phone = new FakePhone()
  const store = await open(phone)
  store.startWorkout('routine-1')
  doSet(store)
  await finished(store)
  at(24, 19)
  await store.retry()
  return { phone, store }
}

test('러닝 날에 실내 달리기를 마치면 러닝 기록이 남고 차례가 한 번 넘어간다', async () => {
  const { phone, store } = await runDay()
  store.startRun()
  runFor(store, 30)
  const record = await finished(store)
  assert.deepEqual([record.kind, record.exercises[0].sets[0].reps, record.exercises[0].sets[0].speed], ['run', 1800, 9])
  await store.retry()
  for (const s of [store, await open(phone)]) {
    assert.equal(s.state.schedule.nextSlotId, 'slot-3')
    assert.equal(todayView(s.state, s.records, s.today).done?.id, record.id)
  }
})

test('메모만 쓰고 끝낸 러닝은 차례를 넘기지 않고 메모는 남는다', async () => {
  const { phone, store } = await runDay()
  store.startRun()
  await store.saveMemo('오늘은 쉴래요')
  const record = await finished(store)
  await store.retry()
  for (const s of [store, await open(phone)]) {
    assert.equal(s.state.schedule.nextSlotId, 'slot-2')
    assert.equal(todayView(s.state, s.records, s.today).done, undefined)
    assert.equal(s.records.find((r) => r.id === record.id)!.memos.length, 1)
  }
})

test('예전에 러닝 했어요로 적은 기록은 마친 것으로 남는다', async () => {
  const { phone, store } = await runDay()
  await store.retry()
  const at = new Date(2026, 11, 24, 7).toISOString()
  phone.files['records/old'] = JSON.stringify({ id: 'old', kind: 'run', date: '2026-12-24', startedAt: at, endedAt: at, gym: '', exercises: [], memos: [], turnBefore: 'slot-2' })
  const again = await open(phone)
  assert.equal(todayView(again.state, again.records, again.today).done?.id, 'old')
  assert.equal(again.state.schedule.nextSlotId, 'slot-3')
})

test('하는 중에 앱이 꺼졌다가 끝난 뒤에 열리면 계획한 시간만큼 마친 것으로 저장돼 있다', async () => {
  const { phone, store } = await runDay()
  store.startRun()
  const { id } = store.active!.exercises[0].sets[0]
  store.updateActive(startTimer(setNumbers(store.active!, id, { weight: null, reps: 1200, speed: 8 }), id, clock.getTime()))
  await store.retry()
  const end = clock.getTime() + READY + 20 * 60_000
  at(24, 19, 10)
  assert.ok((await open(phone)).active!.timer)
  at(24, 23)
  const again = await open(phone)
  const set = again.active!.exercises[0].sets[0]
  assert.deepEqual([set.done, set.reps, set.doneAt, again.active!.timer], [true, 1200, end, undefined])
  await again.retry()
  assert.equal(JSON.parse(phone.files.active).exercises[0].sets[0].done, true)
  // 끝내기를 잊었으므로 끝난 시각은 유산소가 끝난 때다.
  assert.equal(Date.parse((await finished(again)).endedAt), end)
})

test('쓰던 앱을 열면 유산소 네 가지만 더하고 루틴은 바꾸지 않는다', async () => {
  at(24, 19)
  const phone = new FakePhone()
  phone.files.state = JSON.stringify(seed)
  const store = await open(phone)
  assert.deepEqual(store.state.exercises.slice(seed.exercises.length).map((e) => e.name), ['사이클', '인클라인 걷기', '실내 걷기', '실내 달리기'])
  assert.deepEqual(store.state.routines, seed.routines)
  await store.retry()
  assert.equal((await open(phone)).state.exercises.length, seed.exercises.length + 4)
})

test('고친 것은 바로 저장되고, 바뀐 것이 없으면 쓰지 않는다', async () => {
  at(24, 19)
  const phone = new FakePhone()
  const store = await open(phone)
  store.edit((s) => renameRoutine(s, 'routine-1', '밀기'))
  await store.retry()
  assert.equal(savedState(phone).routines[0].name, '밀기')
  delete phone.files.state
  store.edit((s) => s)
  await store.retry()
  assert.equal(phone.files.state, undefined)
})

test('앞날을 바꾸고 원래대로 고르면 처음 상태로 돌아간다', async () => {
  at(24, 19)
  const store = await open(new FakePhone())
  store.changeDay('2026-12-25', { kind: 'rest' })
  assert.deepEqual(store.state.schedule.overrides, { '2026-12-25': { kind: 'rest' } })
  store.changeDay('2026-12-25', { kind: 'run' })
  assert.deepEqual(store.state.schedule.overrides, {})
})

test('오늘 것을 마친 뒤에는 내일부터 세어 앞날을 바꾼다', async () => {
  const { store } = await working()
  doSet(store)
  await finished(store)
  // 차례는 이미 러닝으로 넘어갔다. 내일이 러닝이므로 러닝을 고르면 바꾼 것이 아니다.
  store.changeDay('2026-12-25', { kind: 'run' })
  assert.deepEqual(store.state.schedule.overrides, {})
  store.changeDay('2026-12-25', { kind: 'rest' })
  assert.deepEqual(store.state.schedule.overrides, { '2026-12-25': { kind: 'rest' } })
})

test('마친 뒤 휴식을 골라도 기록과 차례는 그대로고, 다시 켜도 휴식이다', async () => {
  const { phone, store } = await working()
  doSet(store)
  const record = await finished(store)
  store.changeToday({ kind: 'rest' })
  await store.retry()
  const again = await open(phone)
  assert.equal(todayView(again.state, again.records, again.today).plan.kind, 'rest')
  assert.deepEqual(again.records, [record])
  assert.equal(again.state.schedule.nextSlotId, 'slot-2')
  again.changeToday({ kind: 'routine', routineId: 'routine-1' })
  assert.equal(todayView(again.state, again.records, again.today).done?.id, record.id)
})

// 순서에 넣은 휴식

const restOrder = (phone: FakePhone, change: (s: AppState['schedule']) => AppState['schedule']) => {
  const s = savedState(phone)
  phone.files.state = JSON.stringify({ ...s, schedule: change({ ...s.schedule, slots: [
    { id: 'a', activity: { kind: 'run' } }, { id: 'b', activity: { kind: 'rest' } }, { id: 'c', activity: { kind: 'routine', routineId: 'routine-1' } },
  ], nextSlotId: 'a' }) })
}
const todayKind = (store: Store) => todayView(store.state, store.records, store.today).plan.kind

test('차례가 시작된 날이 없는 예전 파일은 마지막 기록의 다음 날로 채운다', async () => {
  at(24, 19)
  const phone = new FakePhone()
  const first = await open(phone)
  first.startRun()
  runFor(first, 30)
  await finished(first)
  await first.retry()
  restOrder(phone, ({ turnFrom: _, ...s }) => ({ ...s, nextSlotId: 'b' }))
  at(25, 9)
  const store = await open(phone)
  assert.equal(store.state.schedule.turnFrom, '2026-12-25')
  assert.equal(todayKind(store), 'rest')
  await store.retry()
  assert.equal(savedState(phone).schedule.turnFrom, '2026-12-25')
  at(26, 9)
  assert.equal(todayKind(store), 'routine')
})

const setsOf = (store: Store, i: number) => store.state.routines[0].items[i].sets

test('운동 중에 바꾼 세트 수는 끝내면 루틴에 이어지고, 바꾸지 않은 운동은 그대로다', async () => {
  const { phone, store } = await working()
  const before = store.state.routines[0].items.map((i) => i.sets)
  let n = 0
  store.updateActive(addSet(store.active!, 0, () => `new${++n}`))
  store.updateActive(removeSet(store.active!, store.active!.exercises[1].sets.at(-1)!.id))
  assert.equal(setsOf(store, 0), before[0], '끝내기 전에는 바꾸지 않는다')
  doSet(store)
  await finished(store)
  assert.deepEqual(store.state.routines[0].items.map((i) => i.sets), before.map((x, i) => (i === 0 ? x + 1 : i === 1 ? x - 1 : x)))
  await store.retry()
  assert.equal(JSON.parse(phone.files.state).routines[0].items[0].sets, before[0] + 1)
})

test('한 것 없이 끝내면 세트 수도 바뀌지 않는다', async () => {
  const { store } = await working()
  const before = setsOf(store, 0)
  store.updateActive(addSet(store.active!, 0, () => 'new'))
  assert.equal(await store.finishWorkout(), null)
  assert.equal(setsOf(store, 0), before)
})

test('기록만 쓰고 꺼졌어도 다시 열면 바꾼 세트 수가 루틴에 이어진다', async () => {
  const { phone, store } = await working()
  const before = setsOf(store, 0)
  store.updateActive(addSet(store.active!, 0, () => 'new'))
  doSet(store)
  await store.retry()
  phone.allowed = 1
  await store.finishWorkout()
  assert.ok(phone.files.active && recordNames(phone).length === 1)
  phone.allowed = Infinity
  assert.equal(setsOf(await open(phone), 0), before + 1)
})

/** 승인된 계획을 받는다. 루틴의 첫 운동을 `sets`세트로 정한다. */
const receivePlan = (store: Store, sets: number) => store.edit((s) => {
  const [routine] = s.routines
  const line = (exerciseId: string, count: number) => {
    const { name, load } = s.exercises.find((e) => e.id === exerciseId)!
    return { exercise_id: exerciseId, name, load, rest: 90, sets: Array(count).fill({ weight: 20, reps: 10 }) }
  }
  const before = routine.items.map((i) => line(i.exerciseId, i.sets))
  const { state, results } = applyPlans(s, [{ key: `claude:mcp-${sets}`, approvedAt: clock.toISOString(), payload: {
    routine_id: routine.id, routine_name: routine.name, before, exercises: [line(routine.items[0].exerciseId, sets), ...before.slice(2)],
  } }])
  assert.equal(results[0].result, 'applied')
  return state
})

test('운동 중에 새 계획을 받았으면 끝내도 그 계획이 정한 세트 수가 남는다', async () => {
  const { store } = await working()
  store.updateActive(addSet(store.active!, 0, () => 'new'))
  receivePlan(store, 5)
  doSet(store)
  await finished(store)
  assert.equal(setsOf(store, 0), 5)
})

test('받아 둔 계획으로 하다가 바꾼 세트 수는, 루틴의 수를 따로 고쳐 두었어도 이어진다', async () => {
  at(24, 19)
  const store = await open(new FakePhone())
  receivePlan(store, 3)
  store.edit((s) => setItem(s, 'routine-1', s.routines[0].items[0].exerciseId, { sets: 5 }))
  store.startWorkout('routine-1')
  assert.equal(store.active!.exercises[0].sets.length, 3)
  store.updateActive(addSet(store.active!, 0, () => 'new'))
  doSet(store)
  await finished(store)
  assert.equal(setsOf(store, 0), 4)
})
