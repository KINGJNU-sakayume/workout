// 플랭크처럼 버티는 운동
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import type { AppState } from '../src/domain/types.ts'
import { applyWatch } from '../src/domain/watch.ts'
import { withCardio } from '../src/domain/cardio.ts'
import { addSet, cancelTimer, canRemove, changeTimer, completeSet, finish, finishTimer, goTo, isFinished, removeSet, settleTimer, start, startTimer, uncheckSet, undoAdjustment, type Active } from '../src/domain/workout.ts'

const seed = withCardio(JSON.parse(readFileSync(new URL('../src/seed.json', import.meta.url), 'utf8')) as AppState)
const T = Date.parse('2026-12-23T10:00:00Z')
let count = 0
const state: AppState = { ...seed, plans: [], exercises: [...seed.exercises, { id: 'hold', name: '버티기', part: '복근', load: 'time', step: 0 }, { id: 'lift', name: '들기', part: '등', load: 'weight', step: 5 }],
  routines: [{ id: 'r', name: '이름', items: [{ exerciseId: 'hold', sets: 3, reps: 30, weight: null, rest: 60 }, { exerciseId: 'lift', sets: 2, reps: 10, weight: 40, rest: 90 }, { exerciseId: 'cycle', sets: 1, reps: 300, weight: null, rest: 0 }] }] }
const begin = () => start(state, 'r', [], new Date(T), () => `h${++count}`)
const [HOLD, LIFT, CYCLE] = [0, 1, 2]
const id = (a: Active, set = 0, e = HOLD) => a.exercises[e].sets[set].id
const brief = (a: Active) => a.exercises[HOLD].sets.map((s) => `${s.reps}${s.done ? '+' : ''}`).join(' ')

test('누르면 바로 버티는 시간이 흐르고, 다 되면 완료하고 끝난 때부터 쉰다', () => {
  let a = begin()
  a = startTimer(a, id(a), T)
  assert.deepEqual(a.timer, { setId: id(a), startedAt: T, endsAt: T + 30_000 })
  assert.equal(settleTimer(a, T + 29_000), a)
  // 폰이 잠겨 있다가 늦게 깨어나도 끝난 시각은 맞다.
  const done = settleTimer(a, T + 50_000)
  assert.equal(brief(done), '30+ 30 30')
  assert.deepEqual([done.timer, done.rest], [undefined, { setId: id(a), endsAt: T + 90_000, total: 60 }])
})

test('일찍 마치면 버틴 만큼 적고, 다음 세트는 그대로 둔다', () => {
  const a = begin()
  const done = finishTimer(startTimer(a, id(a), T), T + 22_300)
  assert.equal(brief(done), '22+ 30 30')
  assert.equal(done.rest!.endsAt, T + 22_300 + 60_000)
})

test('시작한 뒤에는 취소되지 않고, 누르자마자 운동을 끝내면 하지 않은 것이다', () => {
  const a = begin()
  const going = startTimer(a, id(a), T)
  assert.equal(cancelTimer(going, T + 1000), going)
  assert.equal(finish(going, new Date(T)), null)
})

test('10초씩 바꾸고, 지금보다 앞으로 당기면 그때 끝난다', () => {
  const a = begin()
  const going = startTimer(a, id(a), T)
  const more = changeTimer(going, 10, T + 5000)
  assert.deepEqual([more.timer!.endsAt, brief(more)], [T + 40_000, '40 30 30'])
  const less = changeTimer(going, -10, T + 25_000)
  assert.equal(brief(settleTimer(less, T + 25_000)), '25+ 30 30')
  assert.ok(changeTimer(startTimer({ ...a, exercises: a.exercises.map((e) => ({ ...e, sets: e.sets.map((s) => ({ ...s, reps: 5 })) })) }, id(a), T), -10, T).timer, '막 시작한 것은 취소되지 않는다')
})

test('버티는 동안 다른 운동으로 옮기면 적기만 하고 그 운동을 바꾸지 않는다', () => {
  let a = begin()
  a = goTo(startTimer(a, id(a), T), LIFT)
  const done = settleTimer(a, T + 40_000)
  assert.deepEqual([brief(done), done.current, done.rest], ['30+ 30 30', LIFT, undefined])
})

test('워치에서 시작하고 마친 것도 같다', () => {
  const a = begin()
  const timer = (n: string, at: number, endsAt: number) => ({ id: n, type: 'timer' as const, at, setId: id(a), endsAt })
  const going = applyWatch(a, timer('1', T, T + 30_000))
  assert.deepEqual(going.timer, startTimer(a, id(a), T).timer)
  const event = { id: '3', type: 'complete' as const, at: T + 30_000, setId: id(a), weight: null, reps: 30 }
  const { watchEvents: _, ...fromWatch } = applyWatch(going, event)
  const { watchEvents: __, ...fromPhone } = settleTimer(going, T + 40_000)
  assert.deepEqual(fromWatch, fromPhone)
  assert.deepEqual(applyWatch(settleTimer(going, T + 40_000), event).exercises, fromPhone.exercises)
})

test('기록은 목록의 자리가 아니라 한 순서대로 남는다', () => {
  let a = begin()
  a = settleTimer(startTimer(goTo(a, CYCLE), id(a, 0, CYCLE), T), T + 303_000)
  a = completeSet(goTo(a, LIFT), id(a, 0, LIFT), T + 400_000)
  a = settleTimer(startTimer(goTo(a, HOLD), id(a), T + 500_000), T + 600_000)
  a = completeSet(goTo(a, LIFT), id(a, 1, LIFT), T + 700_000)
  assert.deepEqual(finish(a, new Date(T + 800_000))!.exercises.map((e) => e.exerciseId), ['cycle', 'lift', 'hold'])
})

// 세트 추가와 빼기

const lifts = () => goTo(begin(), LIFT)
const liftText = (a: Active) => a.exercises[LIFT].sets.map((s) => `${s.weight}x${s.reps}${s.done ? '+' : ''}`).join(' ')

test('한 세트 더 하면 마지막 세트의 숫자를 따르고, 유산소에는 더하지 않는다', () => {
  const a = completeSet(lifts(), id(lifts(), 0, LIFT), T)
  const more = addSet(setLast(a), LIFT, () => 'new')
  assert.equal(liftText(more).split(' ').at(-1), '45x8')
  assert.equal(more.exercises[LIFT].sets.at(-1)!.id, 'new')
  assert.equal(addSet(a, CYCLE, () => 'x'), a)
})
const setLast = (a: Active): Active => ({ ...a, exercises: a.exercises.map((e, i) => (i === LIFT ? { ...e, sets: e.sets.map((s, j) => (j === 1 ? { ...s, weight: 45, reps: 8 } : s)) } : e)) })

test('아직 안 한 세트만 빼고, 하나 남은 세트와 재고 있는 세트는 빼지 않는다', () => {
  const a = lifts()
  const one = removeSet(a, id(a, 0, LIFT))
  assert.deepEqual([one.exercises[LIFT].sets.length, one.exercises[LIFT].sets[0].id], [1, id(a, 1, LIFT)])
  assert.equal(removeSet(one, id(one, 0, LIFT)), one)
  const done = completeSet(a, id(a, 0, LIFT), T)
  assert.equal(removeSet(done, id(done, 0, LIFT)), done)
  const going = startTimer(begin(), 'x', T)
  const hold = startTimer(going, id(going), T)
  assert.deepEqual([canRemove(hold, id(hold)), canRemove(hold, id(hold, 1))], [false, true])
})

test('남은 세트를 빼서 운동이 끝나면 다음 운동으로 가고 쉬는 시간은 이어진다', () => {
  const a = lifts()
  const done = completeSet(a, id(a, 0, LIFT), T)
  const next = removeSet(done, id(a, 1, LIFT))
  assert.deepEqual([isFinished(next.exercises[LIFT]), next.current, next.rest], [true, HOLD, done.rest])
  // 남은 운동이 없으면 쉬지 않는다.
  const only = { ...done, exercises: [done.exercises[LIFT]], current: 0 }
  assert.equal(removeSet(only, id(a, 1, LIFT)).rest, undefined)
  // 마친 운동에 더하면 그 세트를 할 수 있다.
  const again = addSet(goTo(next, LIFT), LIFT, () => 'again')
  assert.equal(completeSet(again, 'again', T + 1000).exercises[LIFT].sets.at(-1)!.done, true)
})

test('자동으로 바뀐 뒤에 더한 세트도, 되돌리거나 체크를 풀면 원래 숫자로 돌아간다', () => {
  const ruled = lifts()
  ruled.exercises[LIFT] = { ...ruled.exercises[LIFT], rule: { set: 1, below: 8, weight: 35, reps: 10 }, sets: ruled.exercises[LIFT].sets.map((s, i) => (i === 0 ? { ...s, reps: 6 } : s)) }
  const first = id(ruled, 0, LIFT)
  const added = addSet(completeSet(ruled, first, T), LIFT, () => 'added')
  assert.equal(liftText(added), '40x6+ 35x10 35x10')
  assert.equal(liftText(undoAdjustment(added)), '40x6+ 40x10 40x10')
  assert.equal(liftText(uncheckSet(added, first)), '40x6 40x10 40x10')
  // 다른 운동에 더한 세트는 되돌리기와 상관없다.
  assert.equal(addSet(added, HOLD, () => 'other').adjustment, added.adjustment)
})
