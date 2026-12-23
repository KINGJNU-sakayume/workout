// 플랭크처럼 버티는 운동
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import type { AppState } from '../src/domain/types.ts'
import { applyWatch } from '../src/domain/watch.ts'
import { withCardio } from '../src/domain/cardio.ts'
import { cancelTimer, changeTimer, completeSet, finish, finishTimer, goTo, READY, settleTimer, start, startTimer, type Active } from '../src/domain/workout.ts'

const seed = withCardio(JSON.parse(readFileSync(new URL('../src/seed.json', import.meta.url), 'utf8')) as AppState)
const T = Date.parse('2026-12-23T10:00:00Z')
let count = 0
const state: AppState = { ...seed, plans: [], exercises: [...seed.exercises, { id: 'hold', name: '버티기', part: '복근', load: 'time', step: 0 }, { id: 'lift', name: '들기', part: '등', load: 'weight', step: 5 }],
  routines: [{ id: 'r', name: '이름', items: [{ exerciseId: 'hold', sets: 3, reps: 30, weight: null, rest: 60 }, { exerciseId: 'lift', sets: 2, reps: 10, weight: 40, rest: 90 }, { exerciseId: 'cycle', sets: 1, reps: 300, weight: null, rest: 0 }] }] }
const begin = () => start(state, 'r', [], new Date(T), () => `h${++count}`)
const [HOLD, LIFT, CYCLE] = [0, 1, 2]
const id = (a: Active, set = 0, e = HOLD) => a.exercises[e].sets[set].id
const brief = (a: Active) => a.exercises[HOLD].sets.map((s) => `${s.reps}${s.done ? '+' : ''}`).join(' ')

test('5초를 센 뒤에 버티는 시간이 흐르고, 다 되면 완료하고 끝난 때부터 쉰다', () => {
  let a = begin()
  a = startTimer(a, id(a), T)
  assert.deepEqual(a.timer, { setId: id(a), startedAt: T + READY, endsAt: T + READY + 30_000 })
  assert.equal(settleTimer(a, T + 34_000), a)
  // 폰이 잠겨 있다가 늦게 깨어나도 끝난 시각은 맞다.
  const done = settleTimer(a, T + 50_000)
  assert.equal(brief(done), '30+ 30 30')
  assert.deepEqual([done.timer, done.rest], [undefined, { setId: id(a), endsAt: T + 95_000, total: 60 }])
})

test('일찍 마치면 버틴 만큼 적고, 다음 세트는 그대로 둔다', () => {
  const a = begin()
  const done = finishTimer(startTimer(a, id(a), T), T + READY + 22_300)
  assert.equal(brief(done), '22+ 30 30')
  assert.equal(done.rest!.endsAt, T + READY + 22_300 + 60_000)
})

test('자세를 잡는 동안 취소하거나 운동을 끝내면 하지 않은 것이다', () => {
  const a = begin()
  const ready = startTimer(a, id(a), T)
  assert.deepEqual(cancelTimer(ready, T + 3000), a)
  assert.equal(finish(ready, new Date(T + 3000)), null)
  const going = startTimer(a, id(a), T)
  assert.equal(cancelTimer(going, T + 6000), going)
})

test('10초씩 바꾸고, 지금보다 앞으로 당기면 그때 끝난다', () => {
  const a = begin()
  const going = startTimer(a, id(a), T)
  const more = changeTimer(going, 10, T + READY + 5000)
  assert.deepEqual([more.timer!.endsAt, brief(more)], [T + READY + 40_000, '40 30 30'])
  const less = changeTimer(going, -10, T + READY + 25_000)
  assert.equal(brief(settleTimer(less, T + READY + 25_000)), '25+ 30 30')
  assert.ok(changeTimer(startTimer({ ...a, exercises: a.exercises.map((e) => ({ ...e, sets: e.sets.map((s) => ({ ...s, reps: 5 })) })) }, id(a), T), -10, T + READY).timer, '막 시작한 것은 취소되지 않는다')
})

test('버티는 동안 다른 운동으로 옮기면 적기만 하고 그 운동을 바꾸지 않는다', () => {
  let a = begin()
  a = goTo(startTimer(a, id(a), T), LIFT)
  const done = settleTimer(a, T + 40_000)
  assert.deepEqual([brief(done), done.current, done.rest], ['30+ 30 30', LIFT, undefined])
})

test('워치에서 시작하고 취소하고 마친 것도 같다', () => {
  const a = begin()
  const timer = (n: string, at: number, endsAt: number) => ({ id: n, type: 'timer' as const, at, setId: id(a), endsAt })
  const going = applyWatch(a, timer('1', T, T + READY + 30_000))
  assert.deepEqual(going.timer, startTimer(a, id(a), T).timer)
  assert.equal(applyWatch(going, timer('2', T + 2000, T + READY)).timer, undefined)
  const event = { id: '3', type: 'complete' as const, at: T + READY + 30_000, setId: id(a), weight: null, reps: 30 }
  const { watchEvents: _, ...fromWatch } = applyWatch(going, event)
  const { watchEvents: __, ...fromPhone } = settleTimer(going, T + 40_000)
  assert.deepEqual(fromWatch, fromPhone)
  assert.deepEqual(applyWatch(settleTimer(going, T + 40_000), event).exercises, fromPhone.exercises)
})

test('기록은 목록의 자리가 아니라 한 순서대로 남는다', () => {
  let a = begin()
  a = settleTimer(startTimer(goTo(a, CYCLE), id(a, 0, CYCLE), T), T + 300_000)
  a = completeSet(goTo(a, LIFT), id(a, 0, LIFT), T + 400_000)
  a = settleTimer(startTimer(goTo(a, HOLD), id(a), T + 500_000), T + 600_000)
  a = completeSet(goTo(a, LIFT), id(a, 1, LIFT), T + 700_000)
  assert.deepEqual(finish(a, new Date(T + 800_000))!.exercises.map((e) => e.exerciseId), ['cycle', 'lift', 'hold'])
})
