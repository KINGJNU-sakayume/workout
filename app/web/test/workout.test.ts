import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { AppState, Load, Rule, SetNumbers } from '../src/domain/types.ts'
import {
  addMemo, changeRest, completeSet, finish, goTo, needsWeight, repStep, setNumbers, skipRest, start, stepWeight, uncheckSet, undoAdjustment, type Active,
} from '../src/domain/workout.ts'

const began = new Date(2026, 11, 23, 19, 0)
const T = began.getTime()
const ids = () => { let n = 0; return () => `id${n++}` }

type Spec = { id: string; load?: Load; weight?: number | null; reps?: number; sets?: number; rule?: Rule }
function begin(...specs: Spec[]): Active {
  const state: AppState = {
    exercises: specs.map((s) => ({ id: s.id, name: `운동 ${s.id}`, part: '등', load: s.load ?? 'weight', step: 5 })),
    routines: [{ id: 'r', name: '이름', items: specs.map((s) => ({
      exerciseId: s.id, sets: s.sets ?? 3, reps: s.reps ?? 12, weight: s.weight === undefined ? 40 : s.weight, rest: 90 })) }],
    schedule: { mode: 'cycle', slots: [], nextSlotId: null, weekly: [], overrides: {}, countedRecordIds: [] },
    plans: [{ id: 'p', routineId: 'r', approvedAt: '2026-12-23T00:00:00Z', routineExerciseIds: specs.map((s) => s.id),
      exercises: specs.filter((s) => s.rule).map((s) => ({ exerciseId: s.id, rule: s.rule,
        sets: Array(s.sets ?? 3).fill({ weight: s.weight ?? 40, reps: s.reps ?? 12 }) })) }],
    usedPlanIds: [], gym: '헬스장',
  }
  return start(state, 'r', [], began, ids())
}
const set = (a: Active, e: number, s: number) => a.exercises[e].sets[s]
/** 운동 e의 s번째 세트를 이 횟수로 마친다. */
function doSet(a: Active, e: number, s: number, reps?: number, now = T): Active {
  const at = set(a, e, s)
  return completeSet(reps === undefined ? a : setNumbers(a, at.id, { weight: at.weight, reps }), at.id, now)
}
const numbers = (a: Active, e = 0) => a.exercises[e].sets.map((s): SetNumbers => ({ weight: s.weight, reps: s.reps }))
const rule = { set: 2, below: 10, weight: 35, reps: 10 }

test('세트를 마치면 끝나는 시각으로 쉬는 시간이 시작된다', () => {
  const a = doSet(begin({ id: 'a' }), 0, 0)
  assert.equal(set(a, 0, 0).done, true)
  assert.deepEqual(a.rest, { setId: set(a, 0, 0).id, endsAt: T + 90_000, total: 90 })
})

test('마지막 운동의 마지막 세트 뒤에는 쉬지 않는다', () => {
  let a = begin({ id: 'a', sets: 2 })
  a = doSet(doSet(a, 0, 0), 0, 1)
  assert.equal(a.rest, undefined)
})

test('완료를 취소하면 그 세트의 쉬는 시간만 멈춘다', () => {
  const a = doSet(doSet(begin({ id: 'a' }), 0, 0), 0, 1)
  assert.equal(uncheckSet(a, set(a, 0, 1).id).rest, undefined)
  const first = uncheckSet(a, set(a, 0, 0).id)
  assert.equal(set(first, 0, 0).done, false)
  assert.deepEqual(first.rest, a.rest)
})

test('아직 차례가 아닌 세트는 완료되지 않는다', () => {
  const a = begin({ id: 'a' }, { id: 'b' })
  assert.deepEqual(doSet(a, 0, 1), a)
  assert.deepEqual(doSet(a, 1, 0), a)
})

test('이미 마친 세트를 또 마쳐도 쉬는 시간이 다시 시작되지 않는다', () => {
  const a = doSet(begin({ id: 'a' }), 0, 0)
  assert.deepEqual(completeSet(a, set(a, 0, 0).id, T + 5000), a)
})

test('목표를 못 채우면 규칙대로 남은 세트가 바뀌고 되돌릴 수 있다', () => {
  const a = doSet(doSet(begin({ id: 'a', rule }), 0, 0), 0, 1, 7)
  assert.deepEqual(numbers(a), [{ weight: 40, reps: 12 }, { weight: 40, reps: 7 }, { weight: 35, reps: 10 }])
  assert.equal(a.adjustment?.text, '7회라서 남은 세트를 35kg 10회로 바꿨어요')
  const undone = undoAdjustment(a)
  assert.deepEqual(numbers(undone)[2], { weight: 40, reps: 7 })
  assert.equal(undone.adjustment, undefined)
  assert.equal(set(undone, 0, 1).done, true)
})

test('바뀌게 한 세트를 취소하면 바뀐 숫자도 돌아간다', () => {
  const a = doSet(doSet(begin({ id: 'a', rule }), 0, 0), 0, 1, 7)
  assert.deepEqual(numbers(uncheckSet(a, set(a, 0, 1).id))[2], { weight: 40, reps: 7 })
})

test('되돌려도 그 사이 마친 세트의 숫자는 바뀌지 않는다', () => {
  let a = doSet(doSet(begin({ id: 'a', sets: 4, rule }), 0, 0), 0, 1, 7)
  a = undoAdjustment(doSet(a, 0, 2))
  assert.deepEqual(numbers(a).slice(2), [{ weight: 35, reps: 10 }, { weight: 40, reps: 7 }])
})

test('규칙의 횟수를 채웠거나 규칙의 세트가 아니면 바꾸지 않는다', () => {
  assert.equal(doSet(doSet(begin({ id: 'a', rule }), 0, 0), 0, 1, 10).adjustment, undefined)
  assert.equal(doSet(begin({ id: 'a', rule }), 0, 0, 7).adjustment, undefined)
})

test('더 어려워지는 규칙은 쓰지 않는다', () => {
  const harder = { set: 1, below: 10, weight: 45, reps: 10 }
  assert.equal(doSet(begin({ id: 'a', rule: harder }), 0, 0, 7).adjustment, undefined)
  // 도와주는 무게는 숫자가 커지는 쪽이 쉽다.
  assert.equal(doSet(begin({ id: 'a', load: 'assist', rule: { ...harder, weight: 35 } }), 0, 0, 7).adjustment, undefined)
  assert.equal(numbers(doSet(begin({ id: 'a', load: 'assist', rule: harder }), 0, 0, 7))[1].weight, 45)
})

test('운동을 마치면 두고 간 운동으로 돌아오고, 옮겨도 쉬는 시간은 이어진다', () => {
  let a = begin({ id: 'a', sets: 1 }, { id: 'b', sets: 2 }, { id: 'c', sets: 1 }, { id: 'd', sets: 1 })
  a = doSet(a, 0, 0)
  assert.equal(a.current, 1)
  a = doSet(a, 1, 0)
  const { rest } = a
  a = goTo(a, 3)
  assert.deepEqual([a.current, a.rest], [3, rest])
  a = doSet(a, 3, 0)
  assert.equal(a.current, 1)
  assert.equal(set(a, 1, 0).done, true)
})

test('쉬는 시간을 고치고 건너뛴다', () => {
  const a = doSet(begin({ id: 'a' }), 0, 0)
  assert.equal(changeRest(a, 10, T).rest?.endsAt, T + 100_000)
  assert.equal(changeRest(a, -10, T + 85_000).rest?.endsAt, T + 85_000)
  assert.deepEqual(changeRest(a, 10, T + 95_000), a)
  assert.equal(skipRest(a).rest, undefined)
})

test('무게가 빈 세트의 동그라미를 누름: 완료되지 않고 무게를 물어야 한다', () => {
  const a = begin({ id: 'a', weight: null })
  assert.equal(needsWeight(a.exercises[0], set(a, 0, 0)), true)
  assert.equal(completeSet(a, set(a, 0, 0).id, T), a)
})

test('맨몸과 무게가 있는 세트에는 무게를 묻지 않는다', () => {
  const a = begin({ id: 'a', load: 'bodyweight', weight: null }, { id: 'b' })
  assert.equal(needsWeight(a.exercises[0], set(a, 0, 0)), false)
  assert.equal(needsWeight(a.exercises[1], set(a, 1, 0)), false)
  assert.equal(set(doSet(a, 0, 0), 0, 0).done, true)
})

test('40을 확인: 빈 세트가 모두 40kg이고, 다른 운동은 그대로다', () => {
  let a = begin({ id: 'a', weight: null }, { id: 'b', weight: null })
  a = setNumbers(a, set(a, 0, 0).id, { weight: 40, reps: 11 })
  assert.deepEqual(numbers(a), [{ weight: 40, reps: 11 }, { weight: 40, reps: 11 }, { weight: 40, reps: 11 }])
  assert.deepEqual(numbers(a, 1).map((n) => n.weight), [null, null, null])
  a = setNumbers(a, set(a, 0, 0).id, { weight: 45, reps: 11 })
  assert.deepEqual(numbers(a).map((n) => n.weight), [45, 45, 45])
})

test('무게가 비어 있을 때 횟수만 고치면 무게는 빈 채로 횟수가 이어진다', () => {
  const a = begin({ id: 'a', weight: null })
  assert.deepEqual(numbers(setNumbers(a, set(a, 0, 0).id, { weight: null, reps: 8 })),
    [{ weight: null, reps: 8 }, { weight: null, reps: 8 }, { weight: null, reps: 8 }])
})

test('무게를 채워도 이미 마친 세트의 기록은 바꾸지 않는다', () => {
  // 무게 없이 마칠 수 있던 때에 저장된 운동이다.
  const old = begin({ id: 'a', weight: null })
  old.exercises[0].sets[0].done = true
  assert.deepEqual(numbers(setNumbers(old, set(old, 0, 1).id, { weight: 40, reps: 12 })).map((n) => n.weight), [null, 40, 40])
})

test('비어 있을 때 −나 +를 처음 누르면 20kg에서 시작한다', () => {
  assert.deepEqual([stepWeight(null, 1, 5), stepWeight(null, -1, 5)], [20, 20])
  assert.deepEqual([stepWeight(20, 1, 5), stepWeight(22.5, -1, 2.5)], [25, 20])
})

test('첫 세트를 45kg 8회로 바꾸면 모두 바뀌고, 둘째 세트를 다시 바꾸면 둘째부터 바뀐다', () => {
  let a = begin({ id: 'a' })
  a = setNumbers(a, set(a, 0, 0).id, { weight: 45, reps: 12 })
  a = setNumbers(a, set(a, 0, 0).id, { weight: 45, reps: 8 })
  assert.deepEqual(numbers(a), [{ weight: 45, reps: 8 }, { weight: 45, reps: 8 }, { weight: 45, reps: 8 }])
  a = doSet(a, 0, 0)
  a = setNumbers(a, set(a, 0, 1).id, { weight: 40, reps: 8 })
  a = setNumbers(a, set(a, 0, 1).id, { weight: 40, reps: 10 })
  assert.deepEqual(numbers(a), [{ weight: 45, reps: 8 }, { weight: 40, reps: 10 }, { weight: 40, reps: 10 }])
})

test('바꾼 값만 이어진다. 세트마다 무게가 다르면 횟수만 고쳐도 무게는 남는다', () => {
  const a = begin({ id: 'a' })
  a.exercises[0].sets[2].weight = 35
  assert.deepEqual(numbers(setNumbers(a, set(a, 0, 0).id, { weight: 40, reps: 10 })),
    [{ weight: 40, reps: 10 }, { weight: 40, reps: 10 }, { weight: 35, reps: 10 }])
})

test('마친 세트의 숫자를 고쳐도 남은 세트는 그대로다', () => {
  const a = doSet(begin({ id: 'a' }), 0, 0)
  assert.deepEqual(numbers(setNumbers(a, set(a, 0, 0).id, { weight: 50, reps: 5 })).map((n) => n.weight), [50, 40, 40])
})

test('무게와 횟수는 0 아래로 내려가지 않고 횟수는 한 번 이상이다', () => {
  const a = begin({ id: 'a' })
  assert.deepEqual(numbers(setNumbers(a, set(a, 0, 0).id, { weight: -5, reps: 0 }))[0], { weight: 0, reps: 1 })
})

test('메모에는 마친 세트 수와 그 세트의 숫자가 붙고, 빈 글은 저장하지 않는다', () => {
  const a = doSet(doSet(begin({ id: 'a' }), 0, 0), 0, 1, 7)
  assert.deepEqual(addMemo(a, ' \n', ids()), a)
  assert.deepEqual(addMemo(a, ' 무릎이 당겨요 ', () => 'm').memos,
    [{ id: 'm', exerciseId: 'a', name: '운동 a', afterSet: 2, weight: 40, reps: 7, text: '무릎이 당겨요' }])
})

test('끝내면 마친 세트만 이름과 함께 남고 날짜는 시작한 날이다', () => {
  const a = doSet(begin({ id: 'a' }, { id: 'b' }), 0, 0)
  const r = finish(a, new Date(2026, 11, 24, 0, 20))!
  assert.equal(r.date, '2026-12-23')
  assert.deepEqual([r.id, r.routineId, r.routineName, r.gym], [a.id, 'r', '이름', '헬스장'])
  assert.deepEqual(r.exercises, [{ exerciseId: 'a', name: '운동 a', load: 'weight', sets: [{ id: set(a, 0, 0).id, weight: 40, reps: 12 }] }])
})

test('세트도 메모도 없으면 기록이 없고, 메모만 있어도 기록은 남는다', () => {
  const a = begin({ id: 'a' })
  assert.equal(finish(a, began), null)
  assert.equal(finish(addMemo(a, '오늘은 쉴래요', ids()), began)?.memos.length, 1)
})

test('끝내기를 잊으면 마지막 세트를 마친 때에 끝난 것으로 한다', () => {
  const minutes = (n: number) => T + n * 60_000
  const a = doSet(doSet(begin({ id: 'a' }), 0, 0, 12, minutes(5)), 0, 1, 12, minutes(10))
  const ended = (after: number) => (Date.parse(finish(a, new Date(minutes(after)))!.endedAt) - T) / 60_000
  assert.deepEqual([ended(30), ended(70), ended(71), ended(24 * 60)], [30, 70, 10, 10])
  // 기록에는 세트의 숫자만 남긴다.
  assert.deepEqual(Object.keys(finish(a, began)!.exercises[0].sets[0]), ['id', 'weight', 'reps'])
})
test('메모에 그때의 운동 이름을 담는다', () => {
  assert.equal(addMemo(begin({ id: 'a' }), '아파요', ids()).memos[0].name, '운동 a')
})

test('시간으로 하는 운동은 무게를 묻지 않고, 초가 모자라면 규칙대로 줄인다', () => {
  const a = begin({ id: 'a', load: 'time', weight: null, reps: 50, rule: { set: 1, below: 40, weight: 0, reps: 30 } })
  assert.equal(needsWeight(a.exercises[0], set(a, 0, 0)), false)
  assert.deepEqual([repStep('time'), repStep('bodyweight')], [5, 1])
  const next = doSet(a, 0, 0, 35)
  assert.equal(set(next, 0, 0).done, true)
  assert.deepEqual([set(next, 0, 1).weight, set(next, 0, 1).reps], [null, 30])
  assert.equal(next.adjustment!.text, '35초라서 남은 세트를 30초로 바꿨어요')
})
