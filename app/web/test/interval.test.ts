// 구간마다 속도가 다른 러닝과 클로드의 목표
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { withCardio } from '../src/domain/cardio.ts'
import { historyRows, historyStats } from '../src/domain/history.ts'
import { applyPlans, type Approved } from '../src/domain/hubPlan.ts'
import { hubSummary } from '../src/domain/hubSummary.ts'
import { currentGoal } from '../src/domain/numbers.ts'
import { goalView } from '../src/domain/run.ts'
import { lastText } from '../src/domain/text.ts'
import type { AppState, RecordFile } from '../src/domain/types.ts'
import { addToRecord, applyWatch, workoutForWatch, type WatchEvent } from '../src/domain/watch.ts'
import {
  addSet, canRemove, changeGoing, changeTimer, endsBy, finish, finishTimer, isFinished, pauseTimer, READY, removeSet, resumeTimer, setNumbers, settleTimer, startCardio, startRun, startTimer, uncheckSet, type Active,
} from '../src/domain/workout.ts'
import { isState } from '../src/files.ts'
import { Store } from '../src/store.ts'
import { WatchLink } from '../src/watch.ts'
import type { Native } from '../src/native.ts'

const seed = withCardio(JSON.parse(readFileSync(new URL('../src/seed.json', import.meta.url), 'utf8')) as AppState)
const MIN = 60_000
const from = Date.parse('2026-12-24T10:00:00Z')
const at = (minutes: number) => from + minutes * MIN
let n = 0
const id = () => `i${n++}`
const SECTIONS = [{ name: '걷기', seconds: 300, speed: 5 }, { name: '달리기', seconds: 1200, speed: 8 }, { name: '걷기', seconds: 300, speed: 5 }]
let made = 0
const approved = (payload: unknown = { sections: SECTIONS, note: '5분 늘렸어요.' }, minute = made): Approved =>
  ({ key: `claude:mcp-run${++made}`, type: 'run_plan', approvedAt: new Date(at(minute - 999)).toISOString(), payload })
const goal = () => applyPlans(seed, [approved()]).state
/** `from`부터 흐르는 5분 걷기, 20분 달리기, 5분 걷기. */
const going = (): Active => {
  const a = startRun(goal(), [], new Date(from - READY), id, '러닝')!
  return startTimer(a, a.exercises[0].sets[0].id, from - READY)
}
const sets = (a: Active) => a.exercises[0].sets
const brief = (a: Active) => sets(a).map((s) => `${s.name} ${s.reps / 60}${s.done ? '+' : ''}`)

test('승인한 목표의 구간으로 시작하고, 첫 구간이 끝나면 세지 않고 다음 구간이 이어진다', () => {
  const a = going()
  assert.deepEqual(sets(a).map(({ name, speed, reps }) => ({ name, speed, seconds: reps })), SECTIONS)
  const next = settleTimer(a, at(5))
  assert.deepEqual(brief(next), ['걷기 5+', '달리기 20', '걷기 5'])
  assert.deepEqual(next.timer, { setId: sets(a)[1].id, startedAt: at(5), endsAt: at(25) })
  assert.equal(next.overAt, undefined)
})

test('앱이 꺼져 있던 동안 지난 구간은 모두 남고 시각에 맞는 구간에서 이어진다', () => {
  const late = settleTimer(going(), at(26))
  assert.deepEqual(brief(late), ['걷기 5+', '달리기 20+', '걷기 5'])
  assert.deepEqual(late.timer, { setId: sets(late)[2].id, startedAt: at(25), endsAt: at(30) })
  assert.deepEqual(sets(late).map((s) => s.doneAt), [at(5), at(25), undefined])
  const over = settleTimer(going(), at(300))
  assert.deepEqual([brief(over), endsBy(over), over.timer], [['걷기 5+', '달리기 20+', '걷기 5+'], at(30), undefined])
})

test('마치기는 러닝 전체를 마치고, 하지 않은 구간은 적지 않는다', () => {
  const done = finishTimer(going(), at(12))
  assert.deepEqual(brief(done), ['걷기 5+', '달리기 7+'])
  assert.ok(isFinished(done.exercises[0]))
  assert.equal(endsBy(done), undefined, '직접 마친 것은 운동 종료를 한 번 더 누른다')
  const record = finish(going(), new Date(at(12)))!
  assert.deepEqual(record.exercises[0].sets.map(({ name, reps, speed }) => [name, reps, speed]), [['걷기', 300, 5], ['달리기', 420, 8]])
})

test('구간이 막 바뀐 뒤 마치면 그 구간은 하지 않은 것이다', () => {
  assert.deepEqual(brief(finishTimer(going(), at(5) + 20_000)), ['걷기 5+'])
  assert.deepEqual(brief(finishTimer(going(), from + 20_000)), ['걷기 1+'], '첫 구간은 짧아도 남긴다')
})

test('잘못 누른 마치기를 되돌리면 하지 않은 구간도 돌아온다', () => {
  const done = finishTimer(going(), at(12))
  const back = uncheckSet(done, sets(done)[1].id)
  assert.deepEqual(brief(back), ['걷기 5+', '달리기 7', '걷기 5'])
  const again = settleTimer(startTimer(back, sets(back)[1].id, at(13) - READY), at(20))
  assert.equal(again.timer!.setId, sets(back)[2].id)
  const none = finishTimer(going(), at(5) + 20_000)
  assert.deepEqual(brief(uncheckSet(none, sets(none)[0].id)), ['걷기 5', '달리기 20', '걷기 5'])
})

test('하는 중에는 끝난 구간을 눌러도 풀리지 않는다', () => {
  const next = settleTimer(going(), at(6))
  assert.equal(uncheckSet(next, sets(next)[0].id), next)
})

test('−1분, +1분과 멈춤은 지금 구간만 바꾸고 뒤 구간은 그만큼 밀린다', () => {
  let a = changeTimer(settleTimer(going(), at(6)), 60, at(6))
  assert.deepEqual(brief(a), ['걷기 5+', '달리기 21', '걷기 5'])
  a = resumeTimer(pauseTimer(a, at(10)), at(13))
  a = settleTimer(a, at(29))
  assert.deepEqual(a.timer, { setId: sets(a)[2].id, startedAt: at(29), endsAt: at(34) })
})

test('하는 중에 속도를 바꾸면 지금 구간만 나뉜다', () => {
  const a = settleTimer(going(), at(6))
  const next = changeGoing(a, sets(a)[1].id, { ...sets(a)[1], speed: 9 }, at(15))
  assert.deepEqual(sets(next).map((s) => [s.speed, s.legs]), [[5, undefined], [9, [{ seconds: 600, speed: 8 }]], [5, undefined]])
})

test('시작 전에는 구간을 더하고 빼고, 시작한 뒤에는 그러지 못한다', () => {
  const a = startRun(goal(), [], new Date(from), id, '러닝')!
  const more = addSet(a, 0, id)
  assert.deepEqual(brief(more), ['걷기 5', '달리기 20', '걷기 5', '걷기 5'])
  assert.equal(sets(more)[3].speed, 5)
  assert.deepEqual(brief(removeSet(more, sets(more)[1].id)), ['걷기 5', '걷기 5', '걷기 5'])
  const b = going()
  assert.equal(addSet(b, 0, id), b)
  assert.equal(canRemove(b, sets(b)[2].id), false)
  const walk = startCardio(seed, [], new Date(from), id, '유산소', 'cardio', 'incline-walk')!
  assert.equal(addSet(walk, 0, id), walk, '따로 하는 유산소는 한 번이다')
})

test('비어 있던 속도를 정하면 비어 있는 다른 구간에도 들어간다', () => {
  let a = startRun(seed, [], new Date(from), id, '러닝')!
  a = addSet(a, 0, id)
  a = setNumbers(a, sets(a)[0].id, { weight: null, reps: 600, speed: 8 })
  assert.deepEqual(sets(a).map((s) => [s.reps, s.speed]), [[600, 8], [1800, 8]])
  a = setNumbers(a, sets(a)[0].id, { weight: null, reps: 600, speed: 9 })
  assert.deepEqual(sets(a).map((s) => s.speed), [9, 8], '정한 뒤에는 그 구간만 바뀐다')
})

test('목표가 없으면 지난 러닝의 구간으로 시작하고, 바꾼 속도는 마지막 값이다', () => {
  let a = settleTimer(going(), at(6))
  a = changeGoing(a, sets(a)[1].id, { ...sets(a)[1], speed: 9 }, at(15))
  const record = finish(settleTimer(a, at(40)), new Date(at(30)))!
  const next = startRun(seed, [record], new Date(at(3000)), id, '러닝')!
  assert.deepEqual(sets(next).map((s) => [s.name, s.reps, s.speed, s.legs]), [['걷기', 300, 5, undefined], ['달리기', 1200, 9, undefined], ['걷기', 300, 5, undefined]])
  assert.equal(next.planId, undefined)
  assert.equal(lastText(record.exercises[0].sets, 'cardio'), '지난번 30분')
})

test('목표는 거리, 시간, 1km마다와 구간으로 보인다', () => {
  assert.deepEqual(goalView(goal()), {
    km: 3.5, minutes: 30, pace: '8:34', note: '5분 늘렸어요.',
    rows: [{ name: '걷기', numbers: '5.0km/h, 5분' }, { name: '달리기', numbers: '8.0km/h, 20분' }, { name: '걷기', numbers: '5.0km/h, 5분' }],
  })
  assert.equal(goalView(seed), undefined)
})

test('여러 개면 마지막에 승인한 목표를 한 번 쓰고, 옛 목표로 돌아가지 않는다', () => {
  const two = [approved({ sections: [SECTIONS[1]] }, 1), approved({ sections: SECTIONS }, 5)]
  const { state, results } = applyPlans(seed, [two[1], two[0]])
  assert.deepEqual(results.map((r) => r.result), ['applied', 'applied'])
  const now = currentGoal(state)!
  assert.equal(now.sets.length, 3)
  assert.equal(currentGoal({ ...state, usedPlanIds: [now.id] }), undefined)
  assert.equal(applyPlans(state, two).state, state, '다시 받아도 한 번만 넣는다')
  assert.ok(isState(JSON.parse(JSON.stringify(state))))
  assert.equal(isState({ ...state, runPlans: [{}] }), false)
})

test('쓸 수 없는 목표는 넣지 않는다', () => {
  for (const payload of [null, {}, { sections: [] }, { sections: [{ name: '걷기', seconds: 300 }] }, { sections: [{ name: '', seconds: 300, speed: 5 }] },
    { sections: [{ name: '걷기', seconds: 30, speed: 5 }] }, { sections: [{ name: '걷기', seconds: 300, speed: 0 }] }]) {
    const { state, results } = applyPlans(seed, [approved(payload)])
    assert.deepEqual([state, results[0].result], [seed, 'invalid'], JSON.stringify(payload))
  }
})

test('그날 기록에는 구간마다 한 줄이고, 요약에는 구간 이름과 지금 목표가 들어간다', () => {
  const record = finish(settleTimer(going(), at(40)), new Date(at(30)))!
  assert.equal(historyStats(record), '3.5km, 30분, 1km마다 8:34')
  assert.equal(historyRows(record)[0].numbers, '5.0km/h, 5분\n8.0km/h, 20분\n5.0km/h, 5분')
  const summary = hubSummary(goal(), [record], '2026-12-24')
  assert.deepEqual(summary.records[0].exercises[0].sets.map((s) => s.name), ['걷기', '달리기', '걷기'])
  assert.deepEqual(summary.run, { goal: { sections: SECTIONS, note: '5분 늘렸어요.' } })
  assert.equal('run' in hubSummary(seed, [], '2026-12-24'), false)
})

const event = (a: Active, set: number, time: number, over: Partial<WatchEvent> = {}): WatchEvent => {
  const s = sets(a)[set]
  return { id: id(), type: 'complete', at: time, setId: s.id, reps: s.reps, speed: s.speed, section: s.name, exerciseId: 'indoor-run', name: '실내 달리기', load: 'cardio', ...over }
}

test('워치가 끊긴 채 구간을 마치면 다시 연결됐을 때 한 번만 들어간다', () => {
  const a = going()
  const events = [event(a, 0, at(5)), event(a, 1, at(25))]
  const behind = events.reduce(applyWatch, a)
  assert.deepEqual(brief(behind), ['걷기 5+', '달리기 20+', '걷기 5'])
  assert.deepEqual(behind.timer, { setId: sets(a)[2].id, startedAt: at(25), endsAt: at(30) })
  // 폰도 그동안 스스로 넘어갔다.
  const both = [...events, ...events].reduce(applyWatch, settleTimer(a, at(26)))
  assert.deepEqual([brief(both), both.timer], [brief(behind), behind.timer])
})

test('폰에서 마친 뒤 워치가 더 한 구간은 사라지지 않는다', () => {
  const a = going()
  const done = finishTimer(a, at(12))
  const more = applyWatch(done, event(a, 2, at(30)))
  assert.deepEqual(brief(more), ['걷기 5+', '달리기 7+', '걷기 5+'])
  assert.deepEqual(sets(uncheckSet(more, sets(more)[1].id)).map((s) => s.id).length, 3, '되돌려도 두 번 나오지 않는다')
  const record = addToRecord(finish(done, new Date(at(12)))!, event(a, 2, at(30)))
  assert.deepEqual(record.exercises[0].sets.map((s) => [s.name, s.speed, s.reps]), [['걷기', 5, 300], ['달리기', 8, 420], ['걷기', 5, 300]])
})

test('워치에 구간 이름과 구간마다의 값을 보낸다', () => {
  assert.deepEqual(workoutForWatch(going()).exercises[0].sets.map((s) => s.name), ['걷기', '달리기', '걷기'])
})

class Phone implements Native {
  files: Record<string, string> = {}
  alarms: { at: number | null; body: string; then: { endsAt: number; body: string }[] }[] = []
  async readAll() { return Object.fromEntries(Object.entries(this.files).map(([k, v]) => [k, JSON.parse(v)])) }
  async write(name: string, value: unknown) { this.files[name] = JSON.stringify(value) }
  async remove(name: string) { delete this.files[name] }
  async setAside() {}
  async askForAlarm() {}
  async renewal() { return null }
  async share() {}
  async savePhoto() { return 'saved' as const }
  async openSettings() {}
  async setAlarm(kind: 'rest' | 'timer', endsAt: number | null, body: string, then: { endsAt: number; body: string }[] = []) { if (kind === 'timer') this.alarms.push({ at: endsAt, body, then }) }
  async startWatch() {}
  async sendWatch() {}
  onWatch() {}
}

test('목표로 달리고 앱이 꺼졌다 켜져도 이어지고, 저절로 끝나면 목표를 쓴 것이다', async () => {
  let now = from - READY
  const clock = () => new Date(now)
  const phone = new Phone()
  let store = await Store.open(phone, clock, goal())
  store.startRun()
  store.updateActive(startTimer(store.active!, sets(store.active!)[0].id, now))
  await store.stateSaved()
  now = at(6)
  store = await Store.open(phone, clock, seed)
  assert.deepEqual(brief(store.active!), ['걷기 5+', '달리기 20', '걷기 5'])
  await store.stateSaved()
  assert.deepEqual(brief(JSON.parse(phone.files.active)), ['걷기 5+', '달리기 20', '걷기 5'], '끝난 구간은 바로 폰에 있다')
  now = at(31)
  store.settleTimer()
  const record = await store.finishWorkout(new Date(at(30))) as RecordFile
  assert.equal(record.exercises[0].sets.length, 3)
  assert.equal(currentGoal(store.state), undefined)
})

test('폰만 쓰면 구간마다 알림을 미리 걸고, 구간이 바뀔 때는 다시 걸지 않는다', async () => {
  let now = from - READY
  const phone = new Phone()
  const store = await Store.open(phone, () => new Date(now), goal())
  new WatchLink(store, phone, () => new Date(now))
  store.startRun()
  store.updateActive(startTimer(store.active!, sets(store.active!)[0].id, now))
  const all = { at: at(5), body: '다음 달리기 8.0km/h, 20분', then: [{ endsAt: at(25), body: '다음 걷기 5.0km/h, 5분' }, { endsAt: at(30), body: '실내 달리기 완료' }] }
  assert.deepEqual(phone.alarms.at(-1), all)
  const count = phone.alarms.length
  now = at(5) + 20
  store.settleTimer()
  assert.equal(phone.alarms.length, count, '막 울린 알림을 지우지 않는다')
  store.updateActive(changeTimer(store.active!, 60, now))
  assert.deepEqual(phone.alarms.at(-1), { at: at(26), body: '다음 걷기 5.0km/h, 5분', then: [{ endsAt: at(31), body: '실내 달리기 완료' }] })
})
