// 따로 하는 유산소, 저절로 종료, 예전 러닝
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { monthDays } from '../src/domain/calendar.ts'
import { withCardio } from '../src/domain/cardio.ts'
import { hasDetail, historyStats, historyTitle } from '../src/domain/history.ts'
import { hubSummary } from '../src/domain/hubSummary.ts'
import { todayExercises } from '../src/domain/numbers.ts'
import { lastRun } from '../src/domain/run.ts'
import { soloView } from '../src/domain/solo.ts'
import { restView, todayView } from '../src/domain/today.ts'
import type { AppState, Measured, RecordFile, SetNumbers } from '../src/domain/types.ts'
import type { WatchBatch } from '../src/domain/watch.ts'
import { addToRecord, workoutForWatch } from '../src/domain/watch.ts'
import { completeSet, finishTimer, goTo, READY, setDistance, setNumbers, startTimer, uncheckSet } from '../src/domain/workout.ts'
import type { Native, WatchStatus } from '../src/native.ts'
import { Store } from '../src/store.ts'
import { WatchLink } from '../src/watch.ts'

const seed = withCardio(JSON.parse(readFileSync(new URL('../src/seed.json', import.meta.url), 'utf8')) as AppState)
const MIN = 60_000
const walk: SetNumbers = { weight: null, reps: 3600, incline: 6, speed: 4.5 }
seed.routines = seed.routines.map((r, i) => (i ? r : { ...r, items: [{ exerciseId: 'push-up', sets: 1, reps: 10, weight: null, rest: 60 }, { exerciseId: 'incline-walk', sets: 1, rest: 0, ...walk, reps: 1200 }] }))

class FakePhone implements Native {
  files: Record<string, string> = {}
  broken = false
  kinds: string[] = []
  timers: (number | null)[] = []
  receive: (batches: WatchBatch[]) => Promise<void> = async () => {}
  async readAll() { return Object.fromEntries(Object.entries(this.files).map(([k, v]) => [k, JSON.parse(v)])) }
  async write(name: string, value: unknown) { const text = JSON.stringify(value); await null; if (this.broken) throw new Error('자리가 없음'); this.files[name] = text }
  async remove(name: string) { await null; if (this.broken) throw new Error('자리가 없음'); delete this.files[name] }
  async setAside(name: string) { throw new Error(`옆으로 치움: ${name}`) }
  async askForAlarm() {}
  async renewal() { return null }
  async setAlarm(kind: 'rest' | 'timer', endsAt: number | null) { if (kind === 'timer') this.timers.push(endsAt) }
  async share() {}
  async savePhoto() { return 'saved' as const }
  async openSettings() {}
  async startWatch(kind: string) { this.kinds.push(kind) }
  async sendWatch() {}
  onWatch(receive: (batches: WatchBatch[]) => Promise<void>, _: (s: WatchStatus) => void) { this.receive = receive }
}
let clock = new Date(2026, 11, 24, 9, 0)
const at = (hour: number, minute = 0, day = 24) => { clock = new Date(2026, 11, day, hour, minute) }
const later = (ms: number) => { clock = new Date(clock.getTime() + ms) }
const settle = () => new Promise((resolve) => setTimeout(resolve, 5))
async function open(phone = new FakePhone()) {
  const store = await Store.open(phone, () => clock, structuredClone(seed))
  const watch = new WatchLink(store, phone, () => clock)
  const ended: (RecordFile | null)[] = []
  watch.onEnd = (r) => { ended.push(r) }
  return { phone, store, watch, ended }
}
const only = (store: Store) => store.active!.exercises[0].sets[0]
function begin(store: Store, exerciseId = 'incline-walk', numbers = walk): void {
  store.startSolo(exerciseId)
  store.updateActive(setNumbers(store.active!, only(store).id, numbers))
  store.updateActive(startTimer(store.active!, only(store).id, clock.getTime()))
}
/** 시간이 다 될 때까지 한다. */
async function goFor(store: Store, minutes: number) {
  later(READY + minutes * MIN + 20)
  store.settleTimer()
  await settle()
}
const turn = (s: Store) => [todayView(s.state, s.records, s.today).plan, todayView(s.state, s.records, s.today).done, s.state.schedule.nextSlotId]

test('오전에 걸어도 오늘 할 것과 차례는 그대로고, 마무리 걷기는 여전히 20분이다', async () => {
  at(9)
  const { phone, store } = await open()
  const before = turn(store)
  begin(store)
  await goFor(store, 60)
  assert.equal(store.active, null)
  assert.deepEqual([store.records[0].kind, store.records[0].routineId, store.records[0].exercises[0].sets[0].reps], ['cardio', undefined, 3600])
  await store.retry()
  for (const s of [store, (await open(phone)).store]) {
    assert.equal(s.records.length, 1)
    assert.deepEqual(turn(s), before)
    assert.equal(todayExercises(s.state, 'routine-1', s.records, s.today).list[1].sets[0].reps, 1200)
  }
})

test('쉬기로 한 날에 걸어도 휴식이고, 다음에 할 것도 그대로다', async () => {
  at(9)
  const { store } = await open()
  store.changeToday({ kind: 'rest' })
  const before = [turn(store), restView(store.state, store.records, store.today)]
  begin(store)
  await goFor(store, 60)
  assert.deepEqual([turn(store), restView(store.state, store.records, store.today)], before)
  // 걸은 뒤에 바꿔도 오늘 이미 마친 날로 보지 않는다.
  store.changeToday({ kind: 'run' })
  assert.deepEqual(todayView(store.state, store.records, store.today).plan, { kind: 'run' })
})

test('나중에 걸었어도, 늦게 온 근력운동은 차례를 넘긴다', async () => {
  at(9)
  const { phone, store } = await open()
  store.startWorkout('routine-1')
  const a = store.active!
  await store.finishWorkout()
  const slot = store.state.schedule.nextSlotId
  later(MIN)
  begin(store)
  await goFor(store, 60)
  const { id, reps } = a.exercises[0].sets[0]
  await phone.receive([{ workout: workoutForWatch(a).head, events: [{ id: 'e', type: 'complete', at: clock.getTime(), setId: id, reps, exerciseId: 'push-up', name: '푸시업', load: 'bodyweight' }] }])
  assert.equal(store.records.length, 2)
  assert.notEqual(store.state.schedule.nextSlotId, slot)
})

test('따로 할 유산소는 처음에는 인클라인 걷기, 다음부터는 마지막에 한 것과 그 숫자다', async () => {
  at(9)
  const { store } = await open()
  const view = (picked?: string) => soloView(store.state, store.records, store.today, picked)!
  assert.deepEqual([view().exercise.id, view().done, view().others.map((e) => e.id)], ['incline-walk', false, ['cycle', 'indoor-walk', 'indoor-run']])
  begin(store)
  await goFor(store, 60)
  assert.deepEqual([view().numbers, view().done], [walk, true])
  assert.deepEqual([view('indoor-walk').exercise.id, view('indoor-walk').done], ['indoor-walk', false])
  at(9, 0, 25)
  assert.deepEqual([view().numbers, view().done], [walk, false])
  begin(store, 'indoor-walk', { weight: null, reps: 1800, speed: 5 })
  await goFor(store, 30)
  assert.equal(view().exercise.id, 'indoor-walk')
})

test('시간이 다 되면 그 시각으로 저장하고 끝난다. 앱이 꺼져 있었어도 같다', async () => {
  for (const kind of ['run', 'cardio'] as const) {
    at(9)
    const { phone, store, ended } = await open()
    if (kind === 'run') {
      store.startRun()
      store.updateActive(setNumbers(store.active!, only(store).id, { weight: null, reps: 1800, speed: 8 }))
      store.updateActive(startTimer(store.active!, only(store).id, clock.getTime()))
    } else begin(store, 'indoor-walk', { weight: null, reps: 1800, speed: 5 })
    await store.retry()
    const files = { ...phone.files }
    const end = clock.getTime() + READY + 30 * MIN
    await goFor(store, 30)
    assert.deepEqual([store.active, ended.length, ended[0]!.kind, Date.parse(ended[0]!.endedAt)], [null, 1, kind, end])
    // 울리는 알림을 지우지 않는다.
    assert.equal(phone.timers.at(-1), end)

    const closed = new FakePhone()
    closed.files = files
    later(3 * 60 * MIN)
    const again = await open(closed)
    await settle()
    assert.deepEqual([again.store.active, again.store.records.map((r) => Date.parse(r.endedAt))], [null, [end]])
  }
})

test('직접 마치면 종료를 한 번 더 눌러야 끝나고, 되돌릴 수 있다', async () => {
  at(9)
  const { store, ended } = await open()
  begin(store)
  later(READY + 10 * MIN)
  store.updateActive(finishTimer(store.active!, clock.getTime()))
  await settle()
  assert.deepEqual([only(store).done, only(store).reps, ended.length], [true, 600, 0])
  store.updateActive(uncheckSet(store.active!, only(store).id))
  assert.equal(only(store).done, false)
})

test('메모를 쓰는 중이면 닫을 때까지 기다렸다가, 시간이 다 된 시각으로 끝난다', async () => {
  at(9)
  const { store, watch, ended } = await open()
  begin(store)
  const end = clock.getTime() + READY + 60 * MIN
  const release = watch.hold()
  await goFor(store, 60)
  assert.equal(only(store).done, true)
  later(2 * MIN)
  assert.equal(await store.saveMemo('오늘은 가벼웠어요'), true)
  release()
  await settle()
  assert.deepEqual([ended.length, ended[0]!.memos.length, Date.parse(ended[0]!.endedAt)], [1, 1, end])
})

test('사이클은 거리를 답한 뒤에 끝난다. 끝난 시각은 시간이 다 된 때다', async () => {
  for (const distance of [6.5, null]) {
    at(9)
    const { store, ended } = await open()
    begin(store, 'cycle', { weight: null, reps: 1200 })
    const end = clock.getTime() + READY + 20 * MIN
    await goFor(store, 20)
    assert.deepEqual([ended.length, store.active!.overAt], [0, end])
    later(MIN)
    store.updateActive(setDistance(store.active!, only(store).id, distance))
    await settle()
    assert.deepEqual([store.active, Date.parse(ended[0]!.endedAt), ended[0]!.exercises[0].sets[0].distance], [null, end, distance ?? undefined])
  }
})

test('거리를 답하기 전에 워치에서 끝내도 끝난 시각은 시간이 다 된 때다', async () => {
  at(9)
  const { phone, store, ended } = await open()
  begin(store, 'cycle', { weight: null, reps: 1200 })
  const end = clock.getTime() + READY + 20 * MIN
  await goFor(store, 20)
  later(5 * MIN)
  await phone.receive([{ workout: workoutForWatch(store.active!).head, events: [{ id: 'end', type: 'end', at: clock.getTime() }] }])
  assert.deepEqual([store.active, ended.length, Date.parse(ended[0]!.endedAt)], [null, 1, end])
})

test('거리를 답하기 전에 체크를 풀면 저절로 끝나지 않고, 워치를 다시 깨운다', async () => {
  at(9)
  const { phone, store } = await open()
  begin(store, 'cycle', { weight: null, reps: 1200 })
  await goFor(store, 20)
  const count = phone.kinds.length
  store.updateActive(uncheckSet(store.active!, only(store).id))
  assert.deepEqual([store.active!.overAt, phone.kinds.slice(count)], [undefined, ['cycle']])
})

test('저장하지 못하면 끝내지 않고 두었다가, 저장된 뒤에 한 번만 끝난다', async () => {
  at(9)
  const { phone, store, ended } = await open()
  begin(store)
  await store.retry()
  phone.broken = true
  await goFor(store, 60)
  assert.deepEqual([ended.length, only(store).done], [0, true])
  phone.broken = false
  await store.retry()
  await settle()
  assert.deepEqual([store.active, ended.length, store.records.length], [null, 1, 1])
})

test('워치가 먼저 끝난 것을 알려도 한 번만 저장하고 끝난다', async () => {
  at(9)
  const { phone, store, ended } = await open()
  begin(store)
  const a = store.active!
  const { setId, endsAt } = a.timer!
  clock = new Date(endsAt)
  const batch: WatchBatch[] = [{ workout: workoutForWatch(a).head, events: [{ id: 'w', type: 'complete', at: endsAt, setId, reps: 3600, exerciseId: 'incline-walk', name: '인클라인 걷기', load: 'cardio' }] }]
  await phone.receive(batch)
  await settle()
  await phone.receive(batch)
  assert.deepEqual([store.active, ended.length, store.records.length, store.records[0].exercises[0].sets.length], [null, 1, 1, 1])
})

test('근력운동 날은 마지막 걷기의 시간이 다 돼도 저절로 끝나지 않는다', async () => {
  at(9)
  const { store, ended } = await open()
  store.startWorkout('routine-1')
  const { id } = store.active!.exercises[1].sets[0]
  store.updateActive({ ...store.active!, current: 1, exercises: store.active!.exercises.map((e, i) => (i ? e : { ...e, sets: e.sets.map((s) => ({ ...s, done: true })) })) })
  store.updateActive(startTimer(store.active!, id, clock.getTime()))
  await goFor(store, 20)
  assert.deepEqual([ended.length, store.active!.overAt], [0, undefined])
})

test('워치에는 무엇을 재야 하는지 알려 준다', async () => {
  at(9)
  const { phone, store } = await open()
  for (const id of ['cycle', 'incline-walk', 'indoor-walk', 'indoor-run']) {
    store.startSolo(id)
    await store.finishWorkout()
  }
  store.startRun()
  await store.finishWorkout()
  store.startWorkout('routine-1')
  assert.deepEqual(phone.kinds, ['cycle', 'walk', 'walk', 'run', 'run', 'strength'])
})

const record = (kind: RecordFile['kind'], date: string, hour: number, over: Partial<RecordFile> = {}): RecordFile => ({
  id: `${kind}${date}${hour}`, kind, date, startedAt: `${date}T${String(hour).padStart(2, '0')}:00:00Z`, endedAt: `${date}T${String(hour + 1).padStart(2, '0')}:00:00Z`, gym: '', memos: [],
  exercises: [{ exerciseId: 'incline-walk', name: '인클라인 걷기', load: 'cardio', sets: [{ id: 's', ...walk }] }], ...(kind === 'routine' && { routineId: 'routine-1', routineName: '상체' }), ...over,
})

test('달력에는 한 순서대로 두 줄이고, 유산소만 한 날은 휴식이 아니다. 오늘 할 것은 그대로다', () => {
  const records = [record('routine', '2026-12-14', 9), record('cardio', '2026-12-14', 0), record('cardio', '2026-12-15', 0), record('cardio', '2026-12-24', 0)]
  const days = monthDays(seed, records, '2026-12-24', '2026-12').flat()
  const day = (n: number) => days.find((d) => d?.date === `2026-12-${n}`)!
  assert.deepEqual([day(14).done, day(15).done, day(15).rest, day(15).opens], [['유산소', '상체'], ['유산소'], undefined, 'records'])
  assert.deepEqual([day(24).done, day(24).opens, day(24).plan !== undefined], [['유산소'], 'choices', true])
})

test('그날 기록에는 거리와 시간이 나오고, 거리를 모르면 시간만 나온다', () => {
  const r = record('cardio', '2026-12-14', 0)
  assert.deepEqual([historyTitle(r), historyStats(r), hasDetail(r)], ['12월 14일 유산소', '4.5km, 60분', true])
  const cycle = { ...r, exercises: [{ ...r.exercises[0], sets: [{ id: 's', weight: null, reps: 1200 }] }] }
  assert.equal(historyStats(cycle), '20분')
  assert.equal(historyStats({ ...r, exercises: [] }), '')
})

test('클로드가 읽는 요약에도 따로 한 유산소가 있다', () => {
  const [r] = hubSummary(seed, [record('cardio', '2026-12-24', 0)], '2026-12-24').records
  assert.deepEqual([r.kind, 'routineId' in r, r.exercises[0].sets], ['cardio', false, [walk]])
})

test('거리를 모르는 예전 러닝은 날짜와 시간만 안다', () => {
  const old = (date: string, over: Partial<RecordFile> = {}) => record('run', date, 9, { exercises: [], ...over })
  assert.deepEqual(lastRun([old('2026-12-08', { endedAt: '2026-12-08T09:35:00Z' }), old('2026-12-02')]), { date: '2026-12-08', minutes: 35 })
  assert.deepEqual(lastRun([old('2026-12-08', { endedAt: '2026-12-08T09:00:00Z' })]), { date: '2026-12-08', minutes: null })
  // 속도를 모르고 시간만 적은 것은 적은 시간이다.
  assert.deepEqual(lastRun([old('2026-12-08', { exercises: [{ exerciseId: 'indoor-run', name: '', load: 'cardio', sets: [{ id: '1', weight: null, reps: 1500 }] }] })]), { date: '2026-12-08', minutes: 25 })
  const memo = { id: 'm', exerciseId: 'indoor-run', name: '', afterSet: 0, weight: null, reps: null, text: '쉴래요' }
  assert.equal(lastRun([old('2026-12-08', { memos: [memo] }), record('cardio', '2026-12-09', 0)]), undefined)
})


test('근력운동 날도 하고 있는 것의 종류로 워치를 깨운다', async () => {
  at(9)
  const { phone, store, watch } = await open()
  store.edit((x) => ({ ...x, routines: x.routines.map((r) => (r.id === 'routine-1' ? { ...r, items: [{ exerciseId: 'cycle', sets: 1, reps: 300, weight: null, rest: 0 }, ...r.items] } : r)) }))
  store.startWorkout('routine-1')
  assert.equal(phone.kinds.at(-1), 'cycle')
  store.updateActive(completeSet(goTo(store.active!, 1), store.active!.exercises[1].sets[0].id, clock.getTime()))
  watch.restart()
  assert.equal(phone.kinds.at(-1), 'strength')
  const walkAt = store.active!.exercises.findIndex((e) => e.exercise.id === 'incline-walk')
  store.updateActive(startTimer(store.active!, store.active!.exercises[walkAt].sets[0].id, clock.getTime()))
  watch.restart()
  assert.equal(phone.kinds.at(-1), 'walk')
})

test('잰 곳과 거리가 적힌 기록은 다시 열고 워치의 체크를 더해도 그대로고, 클로드가 읽는 요약에는 넣지 않는다', async () => {
  at(9)
  const { phone, store } = await open()
  begin(store)
  await goFor(store, 60)
  const [record] = store.records
  const measured: Measured = { place: 'outdoor', km: 4.2, device: 'watch' }
  phone.files[`records/${record.id}`] = JSON.stringify({ ...record, exercises: record.exercises.map((e) => ({ ...e, measured })) })
  const again = (await open(phone)).store.records[0]
  assert.deepEqual(again.exercises[0].measured, measured)
  const more = addToRecord(again, { id: 'e1', type: 'complete', at: clock.getTime(), setId: 'x', exerciseId: 'incline-walk', weight: null, reps: 60 })
  assert.deepEqual([more.exercises[0].sets.length, more.exercises[0].measured], [2, measured])
  const sent = JSON.stringify(hubSummary(seed, [again], '2026-12-24'))
  assert.ok(sent.includes(record.id) && !sent.includes('outdoor'))
})
