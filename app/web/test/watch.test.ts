import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { test } from 'node:test'
import type { AppState, RecordFile } from '../src/domain/types.ts'
import { CARDIO, withCardio } from '../src/domain/cardio.ts'
import { beginNow, cancelTimer, completeSet, finishTimer, goTo, setNumbers, READY, pauseTimer, removeSet, resumeTimer, settleTimer, start, startCardio, startRun, startTimer, uncheckSet, type Active } from '../src/domain/workout.ts'
import { addToRecord, applyWatch, idleOf, recordOf, workoutForWatch, type WatchBatch, type WatchEvent } from '../src/domain/watch.ts'
import type { Native, WatchStatus } from '../src/native.ts'
import { Store } from '../src/store.ts'
import { WatchLink } from '../src/watch.ts'

const seed: AppState = JSON.parse(readFileSync(new URL('../src/seed.json', import.meta.url), 'utf8'))
seed.routines = seed.routines.map((r) => ({ ...r, items: r.items.map((i) => ({ ...i, weight: 40 })) }))
let clock = new Date(2026, 11, 24, 19, 0)
const T = () => clock.getTime()

class FakePhone implements Native {
  files: Record<string, string> = {}
  broken = false
  sent: { workout: ReturnType<typeof workoutForWatch> | null; acked: string[]; seq: number; idle: { title: string; note: string } }[] = []
  started = 0
  kinds: string[] = []
  alarms: (number | null)[] = []
  timers: (number | null)[] = []
  receive: (batches: WatchBatch[]) => Promise<void> = async () => {}
  status: (s: WatchStatus) => void = () => {}
  async readAll() { return Object.fromEntries(Object.entries(this.files).map(([k, v]) => [k, JSON.parse(v)])) }
  async write(name: string, value: unknown) { const text = JSON.stringify(value); await null; if (this.broken) throw new Error('자리가 없음'); this.files[name] = text }
  async remove(name: string) { await null; if (this.broken) throw new Error('자리가 없음'); delete this.files[name] }
  async setAside() {}
  async askForAlarm() {}
  async renewal() { return null }
  async setAlarm(kind: 'rest' | 'timer', endsAt: number | null) { (kind === 'rest' ? this.alarms : this.timers).push(endsAt) }
  async share() {}
  async savePhoto() { return 'saved' as const }
  async openSettings() {}
  async startWatch(kind: string) { this.started++; this.kinds.push(kind) }
  async sendWatch(text: string) { this.sent.push(JSON.parse(text)) }
  onWatch(receive: (batches: WatchBatch[]) => Promise<void>, status: (s: WatchStatus) => void) { this.receive = receive; this.status = status }
}

async function working() {
  clock = new Date(2026, 11, 24, 19, 0)
  const phone = new FakePhone()
  const store = await Store.open(phone, () => clock, structuredClone(seed))
  const watch = new WatchLink(store, phone, () => clock)
  store.startWorkout(seed.routines[0].id)
  return { phone, store, watch }
}
let count = 0
const headOf = (a: Active): WatchBatch['workout'] => workoutForWatch(a).head
function done(a: Active, exercise = 0, set = 0, values: Partial<WatchEvent> = {}): WatchEvent {
  const e = a.exercises[exercise]
  const { id, weight, reps } = e.sets[set]
  return { id: `e${++count}`, type: 'complete', at: T(), setId: id, weight, reps, exerciseId: e.exercise.id, name: e.exercise.name, load: e.exercise.load, ...values }
}
const batch = (a: Active, ...events: WatchEvent[]): WatchBatch[] => [{ workout: headOf(a), events }]
const last = <X,>(list: X[]) => list[list.length - 1]
const settle = () => new Promise((resolve) => setTimeout(resolve, 5))

test('워치에서 마친 세트는 누른 시각부터 쉬는 시간이 흐른다', () => {
  const a = start(seed, seed.routines[0].id, [], clock, () => `s${++count}`)
  const next = applyWatch(a, done(a, 0, 0, { at: T() - 30_000, reps: 9 }))
  assert.deepEqual([next.exercises[0].sets[0].done, next.exercises[0].sets[0].reps, next.exercises[0].sets[1].reps], [true, 9, a.exercises[0].sets[1].reps])
  assert.equal(next.rest!.endsAt, T() - 30_000 + a.exercises[0].rest * 1000)
})

test('같은 체크가 두 번 와도, 폰에서 취소한 뒤에 다시 와도 한 번만 넣는다', () => {
  const a = start(seed, seed.routines[0].id, [], clock, () => `s${++count}`)
  const event = done(a)
  const once = applyWatch(a, event)
  assert.equal(applyWatch(once, event), once)
  const undone = uncheckSet(once, a.exercises[0].sets[0].id)
  assert.equal(applyWatch(undone, event), undone)
})

test('폰이 이미 마친 세트는 폰의 숫자를 따른다', () => {
  const a = start(seed, seed.routines[0].id, [], clock, () => `s${++count}`)
  const { id } = a.exercises[0].sets[0]
  const phone = completeSet(setNumbers(a, id, { weight: 45, reps: 8 }), id, T())
  const next = applyWatch(phone, done(a, 0, 0, { at: T() + 1000 }))
  assert.deepEqual([next.exercises, next.rest], [phone.exercises, phone.rest])
})

test('폰이 다른 운동으로 옮긴 뒤 늦게 온 체크는 남기되 화면을 옮기지 않는다', () => {
  const a = start(seed, seed.routines[0].id, [], clock, () => `s${++count}`)
  const moved = goTo(a, 2)
  const next = applyWatch(moved, done(a))
  assert.equal(next.exercises[0].sets[0].done, true)
  assert.equal(next.current, 2)
  assert.equal(next.rest, undefined)
})

test('마친 운동을 폰에서 다시 열어 둔 채 워치가 다음 세트를 하면 그 운동으로 가고 쉰다', () => {
  let a = start(seed, seed.routines[0].id, [], clock, () => `s${++count}`)
  a.exercises[0].sets.forEach((_, i) => { a = applyWatch(a, done(a, 0, i)) })
  const next = applyWatch(goTo(a, 0), done(a, 1, 0))
  assert.equal(next.current, 1)
  assert.equal(next.rest!.setId, a.exercises[1].sets[0].id)
})

test('워치에서 정한 무게는 비어 있는 다른 세트에도 들어간다', () => {
  const a = start(seed, seed.routines[0].id, [], clock, () => `s${++count}`)
  a.exercises[0] = { ...a.exercises[0], sets: a.exercises[0].sets.map((s) => ({ ...s, weight: null })) }
  const { id, reps } = a.exercises[0].sets[0]
  const next = applyWatch(a, { id: 'w', type: 'numbers', at: T(), setId: id, weight: 20, reps })
  assert.ok(next.exercises[0].sets.every((s) => s.weight === 20))
})

test('워치에서 늘리거나 건너뛴 휴식은 그 휴식에만 듣는다', () => {
  const a = start(seed, seed.routines[0].id, [], clock, () => `s${++count}`)
  const resting = applyWatch(a, done(a))
  const setId = resting.rest!.setId
  const longer = applyWatch(resting, { id: 'r1', type: 'rest', at: T(), setId, endsAt: resting.rest!.endsAt + 10_000 })
  assert.equal(longer.rest!.endsAt, resting.rest!.endsAt + 10_000)
  assert.equal(applyWatch(longer, { id: 'r2', type: 'rest', at: T(), setId: '다른 세트', endsAt: T() }).rest, longer.rest)
  assert.equal(applyWatch(longer, { id: 'r3', type: 'rest', at: T(), setId, endsAt: T() }).rest, undefined)
})

test('폰 파일에 쓴 뒤에만 받았다고 답한다', async () => {
  const { phone, store } = await working()
  await store.retry()
  phone.broken = true
  const event = done(store.active!)
  await phone.receive(batch(store.active!, event))
  assert.equal(store.active!.exercises[0].sets[0].done, true)
  assert.ok(!last(phone.sent).acked.includes(event.id))
  phone.broken = false
  await phone.receive(batch(store.active!, event))
  assert.ok(last(phone.sent).acked.includes(event.id))
  assert.equal(JSON.parse(phone.files.active).exercises[0].sets[0].done, true)
})

test('폰에서 끝낸 뒤 워치의 체크가 오면 그 기록에 넣는다', async () => {
  const { phone, store } = await working()
  const a = store.active!
  await phone.receive(batch(a, done(a)))
  const record = await store.finishWorkout()
  assert.ok(record && record !== 'unsaved')
  const turn = store.state.schedule.nextSlotId
  const late = done(a, 0, 1, { reps: 7 })
  await phone.receive(batch(a, late))
  await phone.receive(batch(a, late))
  assert.equal(store.records.length, 1)
  assert.deepEqual(store.records[0].exercises[0].sets.map((s) => s.id), a.exercises[0].sets.slice(0, 2).map((s) => s.id))
  assert.equal(store.state.schedule.nextSlotId, turn)
  assert.ok(last(phone.sent).acked.includes(late.id))
  const again = await Store.open(phone, () => clock, structuredClone(seed))
  assert.equal(again.records[0].exercises[0].sets.length, 2)
})

test('폰에서 취소한 체크는 끝낸 뒤 다시 와도 기록에 들어가지 않는다', async () => {
  const { phone, store } = await working()
  const a = store.active!
  const [first, second] = [done(a), done(a, 0, 1)]
  await phone.receive(batch(a, first, second))
  store.updateActive(uncheckSet(store.active!, second.setId!))
  await store.finishWorkout()
  await phone.receive(batch(a, first, second))
  assert.equal(store.records[0].exercises[0].sets.length, 1)
})

test('폰에서 기록 없이 끝냈어도 워치에서 한 세트로 기록을 만들고 차례를 넘긴다', async () => {
  const { phone, store } = await working()
  const a = store.active!
  const turn = store.state.schedule.nextSlotId
  assert.equal(await store.finishWorkout(), null)
  await phone.receive(batch(a, done(a)))
  assert.equal(store.records.length, 1)
  assert.deepEqual([store.records[0].id, store.records[0].routineId, store.records[0].exercises[0].sets.length], [a.id, a.routineId, 1])
  assert.notEqual(store.state.schedule.nextSlotId, turn)
})

test('워치에서 끝내면 폰도 끝나고 요약을 보여준다', async () => {
  const { phone, store, watch } = await working()
  const shown: unknown[] = []
  watch.onEnd = (record) => shown.push(record)
  const a = store.active!
  const end: WatchEvent = { id: 'end', type: 'end', at: T() }
  await phone.receive(batch(a, done(a), end))
  assert.equal(store.active, null)
  assert.deepEqual(shown, [store.records[0]])
  await phone.receive(batch(a, end))
  assert.equal(shown.length, 1)
  assert.ok(last(phone.sent).acked.includes('end'))
  assert.equal(last(phone.sent).workout, null)
})

test('메모를 쓰는 동안에는 워치의 운동 종료를 미뤄 쓰던 글이 사라지지 않는다', async () => {
  const { phone, store, watch } = await working()
  const a = store.active!
  const release = watch.hold()
  await phone.receive(batch(a, done(a), { id: 'end', type: 'end', at: T() }))
  assert.ok(store.active)
  assert.ok(!last(phone.sent).acked.includes('end'))
  release()
  await settle()
  assert.equal(store.active, null)
})

test('운동을 시작하면 워치를 깨우고, 바뀐 것만 번호를 올려 보낸다', async () => {
  const { phone, store } = await working()
  await settle()
  assert.equal(phone.started, 1)
  const before = phone.sent.length
  store.edit((s) => ({ ...s, gym: `${s.gym} ` }))
  assert.equal(phone.sent.length, before)
  store.updateActive(completeSet(store.active!, store.active!.exercises[0].sets[0].id, T()))
  assert.equal(phone.sent.length, before + 1)
  assert.ok(phone.sent.every((s, i, all) => i === 0 || s.seq > all[i - 1].seq))
})

test('워치가 재는 동안에는 폰이 울리지 않고, 끊기면 폰이 알린다', async () => {
  const { phone, store, watch } = await working()
  assert.equal(watch.link, 'none')
  phone.status({ reachable: true, recording: true, interrupted: false })
  store.updateActive(completeSet(store.active!, store.active!.exercises[0].sets[0].id, T()))
  assert.equal(watch.link, 'on')
  assert.equal(last(phone.alarms) ?? null, null)
  phone.status({ reachable: false, recording: true, interrupted: false })
  assert.equal(watch.link, 'lost')
  assert.equal(last(phone.alarms), store.active!.rest!.endsAt)
  phone.status({ reachable: true, recording: false, interrupted: true })
  assert.equal(watch.link, 'ended')
  assert.equal(last(phone.alarms), store.active!.rest!.endsAt)
})

test('워치를 쓴 적이 없으면 끊겼다고 하지 않는다', async () => {
  const { phone, watch } = await working()
  phone.status({ reachable: false, recording: false, interrupted: false })
  assert.equal(watch.link, 'none')
})

test('운동 중이 아니면 오늘 할 것을 알려 준다', () => {
  const today = '2026-12-24'
  const [routine] = seed.routines
  const state = (plan: AppState['schedule']['overrides'][string]): AppState => ({ ...seed, schedule: { ...seed.schedule, overrides: { [today]: plan } } })
  assert.deepEqual(idleOf(state({ kind: 'routine', routineId: routine.id }), [], today), { date: today, title: `오늘은 ${routine.name}`, note: '폰에서 시작하세요', name: routine.name, state: 'ready' })
  assert.deepEqual(idleOf(state({ kind: 'rest' }), [], today), { date: today, title: '오늘은 휴식', note: '', name: '휴식', state: 'rest' })
  assert.deepEqual(idleOf(state({ kind: 'run' }), [], today), { date: today, title: '오늘은 러닝', note: '폰에서 시작하세요', name: '러닝', state: 'ready' })
  const set = { id: 's', weight: 10, reps: 10, done: true }
  const record = { id: 'w', date: today, startedAt: `${today}T10:00:00.000Z`, endedAt: `${today}T11:00:00.000Z`, routineId: routine.id, routineName: routine.name, status: 'completed', exercises: [{ exerciseId: 'e', name: '운동', load: 'weight', sets: [set] }] } as unknown as RecordFile
  assert.deepEqual(idleOf(state({ kind: 'routine', routineId: routine.id }), [record], today), { date: today, title: `오늘은 ${routine.name}`, note: '', name: routine.name, state: 'done' })
  assert.deepEqual(idleOf({ ...seed, routines: [] }, [], today), { date: today, title: '', note: '폰에서 시작하세요' })
})

// 아래는 두 기기를 흉내 낸다. 숫자는 모두 지어낸 것이다.
function dice(n: number) {
  return () => {
    n = (n + 0x6d2b79f5) | 0
    let t = Math.imul(n ^ (n >>> 15), 1 | n)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
type View = ReturnType<typeof workoutForWatch>
/** 워치가 받은 운동에 보내지 못한 것을 겹친 모습. */
const viewed = (a: Active, pending: WatchEvent[]) => pending.reduce(applyWatch, a)

async function twoDevices(n: number): Promise<void> {
  const random = dice(n)
  const pick = <X,>(list: X[]) => list[Math.floor(random() * list.length)]
  clock = new Date(2026, 11, 24, 19, 0)
  let phone = new FakePhone()
  let store = await Store.open(phone, () => clock, structuredClone(seed))
  let link = new WatchLink(store, phone, () => clock)
  store.startWorkout(seed.routines[0].id)
  const a = store.active!
  let seen: Active | null = a
  let pending: WatchEvent[] = []
  let made = 0
  const checked = new Set<string>()
  const cancelled = new Set<string>()
  const talk = async () => {
    if (pending.length > 0) await phone.receive([{ workout: headOf(a), events: structuredClone(pending) }])
    const { acked } = last(phone.sent)
    pending = pending.filter((e) => !acked.includes(e.id))
    seen = store.active && structuredClone(store.active)
  }
  for (let i = 0; i < 40; i++) {
    clock = new Date(T() + 7000)
    const act = pick(['watch', 'watch', 'watch', 'phone', 'phone', 'jump', 'undo', 'talk', 'talk', 'lose', 'fail', 'crash', ...(i > 25 ? ['finish'] : [])])
    const live = store.active
    if (act === 'watch' && seen) {
      const v = viewed(seen, pending)
      const at = v.exercises[v.current].sets.findIndex((s) => !s.done)
      if (at >= 0) {
        const event = done(v, v.current, at, { id: `w${++made}` })
        checked.add(event.setId!)
        pending.push(event)
      }
    } else if (act === 'phone' && live) {
      const s = live.exercises[live.current].sets.find((x) => !x.done)
      if (s) { store.updateActive(completeSet(live, s.id, T())); checked.add(s.id) }
    } else if (act === 'jump' && live) store.updateActive(goTo(live, Math.floor(random() * live.exercises.length)))
    else if (act === 'undo' && live) {
      const s = pick(live.exercises.flatMap((e) => e.sets.filter((x) => x.done)))
      if (s) { store.updateActive(uncheckSet(live, s.id)); cancelled.add(s.id) }
    } else if (act === 'talk') await talk()
    else if (act === 'lose' && pending.length > 0) await phone.receive([{ workout: headOf(a), events: structuredClone(pending) }]) // 답이 오지 않음
    else if (act === 'fail') phone.broken = random() < 0.5
    else if (act === 'crash') {
      // 폰 앱이 꺼진다. 폰이 저장하지 못한 폰의 체크는 이 시험에서 세지 않는다.
      phone.broken = false
      await store.retry()
      const { files } = phone
      phone = new FakePhone(); phone.files = { ...files }
      store = await Store.open(phone, () => clock, structuredClone(seed))
      link = new WatchLink(store, phone, () => clock)
      await store.retry()
    } else if (act === 'finish') { phone.broken = false; await store.finishWorkout() }
  }
  phone.broken = false
  await store.retry()
  await talk(); await talk()
  assert.equal(pending.length, 0, '폰이 모두 받았다고 답한다')
  await store.finishWorkout()
  await store.retry()
  const again = await Store.open(phone, () => clock, structuredClone(seed))
  const kept = again.records.flatMap((r) => r.exercises.flatMap((e) => e.sets.map((s) => s.id)))
  assert.equal(new Set(kept).size, kept.length, '같은 세트가 두 번 남지 않는다')
  for (const id of checked) if (!cancelled.has(id)) assert.ok(kept.includes(id), `체크한 세트가 남아 있다: ${id}`)
  assert.ok(again.records.length <= 1)
  assert.equal(link.link, 'none')
}

test('끊기고 꺼지고 저장에 실패해도 두 기기에서 한 체크가 모두 한 번씩 남는다', async () => {
  const failed: string[] = []
  for (let n = 1; n <= Number(process.env.SEEDS ?? 150); n++) await twoDevices(n).catch((e: Error) => failed.push(`씨앗 ${n}: ${e.message}`))
  assert.deepEqual(failed, [])
})

/** Swift 시험이 같은 모양으로 만들어 비교한다. */
const brief = (v: View) => [
  v.current, v.rest ? `${v.rest.setId} ${v.rest.endsAt} ${v.rest.total}` : '-', v.timer ? `${v.timer.setId} ${v.timer.startedAt} ${v.timer.endsAt} ${v.timer.pausedAt ?? '-'}` : '-', v.applied.length, v.overAt ?? '-',
  ...v.exercises.flatMap((e) => e.sets.map((s) => `${s.weight ?? '-'}x${s.reps}${s.done ? '+' : ''}`)),
].join(',')

test('워치에서 고친 숫자는 아래 세트에도 이어지고, 늦게 온 완료는 폰에서 고친 아래 세트를 되돌리지 않는다', () => {
  const a = start(seed, seed.routines[0].id, [], clock, () => `s${++count}`)
  const { sets } = a.exercises[0]
  const pairs = (x: Active) => x.exercises[0].sets.map((s) => [s.weight, s.reps])
  const edited = applyWatch(a, { id: `e${++count}`, type: 'numbers', at: T(), setId: sets[0].id, weight: 45, reps: 8 })
  assert.deepEqual(pairs(edited), sets.map(() => [45, 8]))
  const late = applyWatch(edited, done(a))
  assert.deepEqual(pairs(late), sets.map((s, i) => (i === 0 ? [s.weight, s.reps] : [45, 8])))
})

test('워치의 Swift 규칙과 맞춰 볼 자료가 지금 규칙과 같다', () => {
  const random = dice(7)
  const pick = <X,>(list: X[]) => list[Math.floor(random() * list.length)]
  const cases: { before: View; event: WatchEvent; after: string }[] = []
  for (let g = 0; g < 12; g++) {
    let n = 0
    const loads = ['weight', 'assist', 'bodyweight', 'time'] as const
    const state: AppState = {
      ...seed, usedPlanIds: [],
      exercises: [...CARDIO, ...loads.map((load, i) => ({ id: `x${i}`, name: `운동 ${i}`, part: '등', load, step: 2.5 }))],
      routines: [{ id: 'r', name: '이름', items: loads.map((load, i) => ({ exerciseId: `x${i}`, sets: 3, reps: 10, rest: 60 + i * 10, weight: load === 'weight' && g % 3 === 0 ? null : 30 })) }].map((r) => (g < 8 ? r : {
        ...r, items: [{ exerciseId: 'cycle', sets: 1, reps: 300, weight: null, rest: 0 }, ...r.items.slice(0, 2),
          { exerciseId: 'incline-walk', sets: 1, reps: 600, weight: null, rest: 0, ...(g % 2 && { incline: 10, speed: 5 }) }],
      })),
      plans: g % 2 ? [{ id: 'p', routineId: 'r', approvedAt: '2026-12-01T00:00:00Z', routineExerciseIds: loads.map((_, i) => `x${i}`),
        exercises: loads.map((load, i) => ({ exerciseId: `x${i}`, rule: { set: 2, below: 8, weight: load === 'assist' ? 35 : 25, reps: 7 },
          sets: Array(3).fill({ weight: 30, reps: 10 }) })) }] : [],
    }
    let a = start(state, 'r', [], new Date('2026-12-24T10:00:00Z'), () => `g${g}-${n++}`)
    let at = Date.parse('2026-12-24T10:00:00Z')
    if (g === 8) {
      // 폰에서 취소한 뒤에 온 `바로 시작`
      const event: WatchEvent = { id: 'begin', type: 'timer', at, setId: a.exercises[0].sets[0].id, startsAt: at, endsAt: at + 300_000 }
      cases.push({ before: workoutForWatch(a), event, after: brief(workoutForWatch(applyWatch(a, event))) })
    }
    for (let i = 0; i < 20; i++) {
      at += random() < 0.3 ? 1000 : 20_000
      if (random() < 0.15) a = goTo(a, Math.floor(random() * 4))
      if (random() < 0.05) a = uncheckSet(a, pick(pick(a.exercises).sets).id)
      const e = random() < 0.8 ? a.exercises[a.current] : pick(a.exercises)
      const s = (random() < 0.85 && e.sets.find((x) => !x.done)) || pick(e.sets)
      const id = random() < 0.05 && a.watchEvents ? pick(a.watchEvents) : `g${g}-e${i}`
      const weight = s.weight === null ? (e.exercise.load === 'weight' ? 20 : null) : pick([s.weight, s.weight + 2.5])
      const cardio = e.exercise.load === 'cardio'
      const hold = e.exercise.load === 'time'
      const ready = a.timer && at < a.timer.startedAt ? a.timer : undefined
      const event: WatchEvent = ready && random() < 0.6
        ? { id, type: 'timer', at, setId: ready.setId, ...(random() < 0.5 ? { startsAt: at, endsAt: ready.endsAt - ready.startedAt + at } : { endsAt: ready.startedAt }) }
        : random() < 0.05 ? { id, type: 'complete', at, setId: `gone${i}`, weight, reps: 9, exerciseId: e.exercise.id }
        : (cardio || hold) && random() < 0.6
        ? { id, type: 'timer', at, setId: s.id, endsAt: a.timer?.setId === s.id ? (hold && random() < 0.3 ? a.timer.startedAt : a.timer.endsAt + (hold ? 10_000 : 60_000)) : at + (cardio ? READY : 0) + s.reps * 1000 }
        : random() < 0.2 ? { id, type: 'rest', at, setId: a.rest?.setId ?? s.id, endsAt: pick([at, at + 10_000]) }
        : { id, type: random() < 0.25 ? 'numbers' : 'complete', at, setId: s.id, weight, reps: cardio ? pick([s.reps, 60, 725]) : pick([s.reps, 6, 0, 12]) }
      const next = applyWatch(a, event)
      cases.push({ before: workoutForWatch(a), event, after: brief(workoutForWatch(next)) })
      a = next
    }
  }
  // 러닝과 따로 하는 유산소. 시간이 다 된 것과 직접 마친 것을 가린다.
  for (const [i, id] of ['cycle', 'incline-walk', 'indoor-run'].entries()) {
    const from = Date.parse('2026-12-24T10:00:00Z')
    let n = 0
    let a = startCardio(withCardio(seed), [], new Date(from), () => `k${i}-${n++}`, '이름', i === 2 ? 'run' : 'cardio', id)!
    a = setNumbers(a, a.exercises[0].sets[0].id, { weight: null, reps: 600, incline: 6, speed: 5 })
    a = startTimer(a, a.exercises[0].sets[0].id, from)
    for (const at of [a.timer!.endsAt - 60_000, a.timer!.endsAt]) {
      const event: WatchEvent = { id: `k${at}`, type: 'complete', at, setId: a.timer!.setId, reps: 600 }
      cases.push({ before: workoutForWatch(a), event, after: brief(workoutForWatch(applyWatch(a, event))) })
    }
  }
  // 멈춤과 계속. 두 번 누르거나, 세는 동안이거나, 멈춘 채로 늘리고 마쳐도 같다.
  for (const [i, id] of ['incline-walk', 'x3'].entries()) {
    const from = Date.parse('2026-12-24T10:00:00Z')
    const state: AppState = { ...withCardio(seed), usedPlanIds: [], plans: [], exercises: [...CARDIO, { id: 'x3', name: '버티기', part: '등', load: 'time', step: 0 }], routines: [{ id: 'r', name: '이름', items: [{ exerciseId: id, sets: 1, reps: 600, weight: null, rest: 0, incline: 6, speed: 5 }] }] }
    let n = 0
    let a = start(state, 'r', [], new Date(from), () => `q${i}-${n++}`)
    const setId = a.exercises[0].sets[0].id
    a = startTimer(a, setId, from)
    const end = a.timer!.endsAt
    const steps: Omit<WatchEvent, 'id'>[] = [
      { type: 'pause', at: from + 1000 }, { type: 'resume', at: from + 2000 }, { type: 'pause', at: from + 60_000 }, { type: 'pause', at: from + 70_000 },
      { type: 'timer', at: from + 80_000, endsAt: end + 60_000 }, { type: 'resume', at: from + 50_000 }, { type: 'pause', at: from + 90_000 },
      { type: 'resume', at: from + 190_000 }, { type: 'pause', at: end + 900_000 }, { type: 'pause', at: from + 300_000 }, { type: 'complete', at: from + 300_000, reps: 180 },
    ]
    for (const [k, step] of steps.entries()) {
      const event: WatchEvent = { id: `q${i}-e${k}`, setId, ...step }
      const next = applyWatch(a, event)
      cases.push({ before: workoutForWatch(a), event, after: brief(workoutForWatch(next)) })
      a = next
    }
  }
  // 구간 러닝. 저절로 이어지고, 직접 마치면 남은 구간이 빠지고, 폰이 뺀 구간을 워치가 했으면 되살린다.
  const MIN = 60_000
  type Step = Omit<WatchEvent, 'id' | 'setId'> & { set: number }
  const runs: Step[][] = [
    [{ type: 'complete', set: 0, at: 5 * MIN, reps: 300 }, { type: 'complete', set: 1, at: 25 * MIN, reps: 1200 }, { type: 'complete', set: 2, at: 30 * MIN, reps: 300 }],
    [{ type: 'complete', set: 0, at: 5 * MIN, reps: 300 }, { type: 'complete', set: 1, at: 12 * MIN, reps: 420 }, { type: 'complete', set: 2, at: 30 * MIN, reps: 290, speed: 5, section: '걷기', exerciseId: 'indoor-run' }],
    [{ type: 'complete', set: 0, at: 5 * MIN, reps: 300 }, { type: 'complete', set: 1, at: 5 * MIN + 29_999, reps: 60 }, { type: 'complete', set: 1, at: 25 * MIN, reps: 1200, exerciseId: 'indoor-run' }],
    [{ type: 'complete', set: 0, at: 20_000, reps: 60 }],
    [{ type: 'complete', set: 0, at: 6 * MIN, reps: 300 }, { type: 'pause', set: 1, at: 10 * MIN }, { type: 'timer', set: 1, at: 10 * MIN, endsAt: 26 * MIN }, { type: 'resume', set: 1, at: 12 * MIN }, { type: 'complete', set: 1, at: 28 * MIN, reps: 1260 }, { type: 'pause', set: 1, at: 29 * MIN }],
    [{ type: 'pause', set: 0, at: 2 * MIN }, { type: 'complete', set: 0, at: 2 * MIN, reps: 120 }],
  ]
  for (const [i, steps] of [...runs, [runs[0][0]]].entries()) {
    const from = Date.parse('2026-12-24T10:00:00Z')
    const state: AppState = { ...withCardio(seed), runPlans: [{ id: 'g', approvedAt: '2026-12-24T09:00:00Z', sets: [['걷기', 300, 5], ['달리기', 1200, 8], ['걷기', 300, 5]].map(([name, reps, speed]) => ({ name: name as string, weight: null, reps: reps as number, speed: speed as number })) }] }
    let n = 0
    let a = startRun(state, [], new Date(from), () => `g${i}-${n++}`, '이름')!
    const ids = a.exercises[0].sets.map((s) => s.id)
    // 마지막 것은 시작하지 않았을 때다.
    if (i < runs.length) a = startTimer(a, ids[0], from - READY)
    for (const [k, { set, at, endsAt, ...step }] of steps.entries()) {
      const event: WatchEvent = { id: `g${i}-e${k}`, setId: ids[set], at: from + at, ...(endsAt !== undefined && { endsAt: from + endsAt }), ...step }
      const next = applyWatch(a, event)
      cases.push({ before: workoutForWatch(a), event, after: brief(workoutForWatch(next)) })
      a = next
    }
  }
  const file = new URL('../../../packages/WorkoutCore/Tests/WorkoutCoreTests/watch-cases.json', import.meta.url)
  const text = `[\n${cases.map((c) => JSON.stringify(c)).join(',\n')}\n]\n`
  if (process.env.WRITE_CASES) writeFileSync(file, text)
  assert.ok(readFileSync(file, 'utf8') === text, '규칙이 바뀌었다. WRITE_CASES=1 npm test 뒤 swift test를 돌린다')
})

// 유산소

const withWalk: AppState = withCardio({ ...seed, routines: [{ id: 'r', name: '이름', items: [
  { exerciseId: 'cycle', sets: 1, reps: 300, weight: null, rest: 0 }, { exerciseId: 'incline-walk', sets: 1, reps: 1200, weight: null, rest: 0, incline: 10, speed: 5 },
] }] })
const walking = () => start(withWalk, 'r', [], clock, () => `s${++count}`)
const timer = (a: Active, exercise: number, endsAt: number, at = T()): WatchEvent => ({ id: `e${++count}`, type: 'timer', at, setId: a.exercises[exercise].sets[0].id, endsAt })

test('워치에서 시작한 유산소는 누른 시각부터 흐르고, 늘리면 끝나는 시각만 바뀐다', () => {
  const a = walking()
  const going = applyWatch(a, timer(a, 0, T() + 300_000, T() - READY))
  assert.deepEqual(going.timer, { setId: a.exercises[0].sets[0].id, startedAt: T(), endsAt: T() + 300_000 })
  const longer = applyWatch(going, timer(a, 0, T() + 360_000, T() + 60_000))
  assert.deepEqual([longer.timer!.startedAt, longer.timer!.endsAt, longer.exercises[0].sets[0].reps], [T(), T() + 360_000, 360])
  // 다른 유산소는 끝날 때까지 시작할 수 없다.
  assert.equal(applyWatch(going, timer(a, 1, T() + 900_000)).timer, going.timer)
})

test('워치에서 세는 동안 누르면 폰에서도 그때 시작한 것이다', () => {
  const a = walking()
  const ready = applyWatch(a, timer(a, 0, T() + READY + 300_000))
  assert.equal(ready.timer!.startedAt, T() + READY)
  const at = T() + 1000
  const event = { ...timer(a, 0, at + 300_000, at), startsAt: at }
  assert.deepEqual(applyWatch(ready, event).timer, beginNow(ready, at).timer)
  // 이미 시작했으면 시작한 시각은 늦춰지지 않는다.
  assert.equal(applyWatch(beginNow(ready, at), { ...event, id: 'late', startsAt: at + 500 }).timer!.startedAt, at)
  // 폰에서 막 취소했어도 다시 세지 않고, 할 시간도 그대로다.
  const again = applyWatch(cancelTimer(ready, at - 100), event)
  assert.deepEqual([again.timer, again.exercises[0].sets[0].reps], [beginNow(ready, at).timer, 300])
})

test('폰에서 뺀 세트를 워치가 이미 마쳤으면 마친 세트로 되살린다', () => {
  const a = start(seed, seed.routines[0].id, [], clock, () => `s${++count}`)
  const { sets } = a.exercises[0]
  const event = done(a, 0, sets.length - 1, { reps: 9 })
  const removed = removeSet(a, sets.at(-1)!.id)
  const back = applyWatch(removed, event)
  assert.deepEqual(back.exercises[0].sets.filter((s) => s.done).map((s) => [s.id, s.reps]), [[event.setId, 9]])
  assert.equal(back.exercises[0].sets.length, sets.length)
  assert.equal(applyWatch(back, event), back)
  assert.equal(applyWatch(removed, { ...event, id: 'n', type: 'numbers' }).exercises, removed.exercises)
})

test('폰과 워치가 함께 끝내도 한 번만 마치고, 폰이 저장한 시간을 따른다', () => {
  let a = walking()
  a = startTimer(goTo(a, 1), a.exercises[1].sets[0].id, T() - READY)
  const phone = settleTimer(a, T() + 1_200_000)
  const both = applyWatch(phone, done(a, 1, 0, { at: T() + 1_201_000, reps: 1260, weight: null }))
  assert.deepEqual(both.exercises, phone.exercises)
  const watchFirst = applyWatch(a, done(a, 1, 0, { at: T() + 720_000, reps: 720, weight: null }))
  assert.deepEqual([watchFirst.timer, watchFirst.exercises[1].sets[0].reps, watchFirst.exercises[1].sets[0].speed, watchFirst.rest], [undefined, 720, 5, undefined])
  assert.equal(settleTimer(watchFirst, T() + 1_200_000), watchFirst)
})

test('폰이 끝낸 뒤 워치의 유산소가 늦게 오면 경사와 속도까지 기록에 넣는다', () => {
  const a = walking()
  const event = done(a, 1, 0, { weight: null, reps: 1200, incline: 10, speed: 5 })
  const record = addToRecord(recordOf(headOf(a)), event)
  assert.deepEqual(record.exercises[0].sets, [{ id: event.setId, weight: null, reps: 1200, incline: 10, speed: 5 }])
  assert.equal(addToRecord(record, event), record)
})

test('러닝 날의 기록은 워치에서 늦게 와도 러닝이다. 시작만 하고 끝내지 않았으면 기록을 만들지 않는다', async () => {
  const { phone, store } = await working()
  await store.finishWorkout()
  store.startRun()
  const a = store.active!
  assert.equal(headOf(a).kind, 'run')
  await store.finishWorkout()
  assert.equal(store.active, null)
  await phone.receive([{ workout: headOf(a), events: [timer(a, 0, T() + 60_000)] }])
  assert.equal(store.records.length, 0)
  await phone.receive([{ workout: headOf(a), events: [done(a, 0, 0, { weight: null, reps: 60, speed: 8 })] }])
  assert.deepEqual(store.records.map((r) => [r.kind, r.exercises[0].sets[0].speed]), [['run', 8]])
})

test('유산소가 끝나는 것은 쉬는 시간 알림을 꺼도 폰이 알리고, 막 울린 알림은 지우지 않는다', async () => {
  const { phone, store } = await working()
  await store.finishWorkout()
  store.edit((s) => ({ ...s, restAlarm: false }))
  store.startRun()
  assert.equal(phone.kinds.at(-1), 'run')
  const { id } = store.active!.exercises[0].sets[0]
  store.updateActive(startTimer(setNumbers(store.active!, id, { weight: null, reps: 60, speed: 8 }), id, T()))
  assert.equal(last(phone.timers), T() + READY + 60_000)
  const count = phone.timers.length
  clock = new Date(T() + READY + 60_100)
  store.settleTimer()
  assert.equal(store.active!.exercises[0].sets[0].done, true)
  assert.equal(phone.timers.length, count)
})

test('일찍 마치면 예약한 알림을 지운다', async () => {
  const { phone, store } = await working()
  await store.finishWorkout()
  store.startRun()
  const { id } = store.active!.exercises[0].sets[0]
  store.updateActive(startTimer(setNumbers(store.active!, id, { weight: null, reps: 60, speed: 8 }), id, T()))
  clock = new Date(T() + 58_000)
  store.updateActive(finishTimer(store.active!, T()))
  assert.equal(last(phone.timers), null)
})

test('버티는 운동은 끝나는 알림과 그 뒤 쉬는 시간의 알림을 미리 함께 예약하고, 끝나도 다시 예약하지 않는다', async () => {
  const { phone, store } = await working()
  await store.finishWorkout()
  store.edit((s) => ({ ...s, exercises: [...s.exercises, { id: 'hold', name: '버티기', part: '복근', load: 'time', step: 0 }],
    routines: [{ id: 'h', name: '이름', items: [{ exerciseId: 'hold', sets: 2, reps: 30, weight: null, rest: 60 }] }] }))
  store.startWorkout('h')
  const from = T()
  store.updateActive(startTimer(store.active!, store.active!.exercises[0].sets[0].id, from))
  assert.deepEqual([last(phone.timers), last(phone.alarms)], [from + 30_000, from + 90_000])
  const counts = [phone.timers.length, phone.alarms.length]
  clock = new Date(from + 30_020)
  store.settleTimer()
  assert.equal(store.active!.rest!.endsAt, from + 90_000)
  assert.deepEqual([phone.timers.length, phone.alarms.length], counts)
})

test('멈추면 폰의 끝나는 알림을 지우고, 계속하면 늦춘 시각으로 다시 건다', async () => {
  const { phone, store } = await working()
  await store.finishWorkout()
  store.startSolo('indoor-walk')
  const set = store.active!.exercises[0].sets[0]
  store.updateActive(startTimer(setNumbers(store.active!, set.id, { weight: null, reps: 600, speed: 5 }), set.id, T() - READY))
  assert.equal(last(phone.timers), T() + 600_000)
  store.updateActive(pauseTimer(store.active!, T() + 60_000))
  assert.equal(last(phone.timers), null)
  store.updateActive(resumeTimer(store.active!, T() + 90_000))
  assert.equal(last(phone.timers), T() + 630_000)
})
