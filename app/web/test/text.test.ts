import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { AppState, RecordFile } from '../src/domain/types.ts'
import { clock, lastText, nextText, pastMemo, withObject } from '../src/domain/text.ts'
import { completeSet, goTo, start, type Active } from '../src/domain/workout.ts'

const state: AppState = {
  exercises: [
    { id: 'a', name: '첫 운동', part: '', load: 'weight', step: 5 },
    { id: 'b', name: '둘째 운동', part: '', load: 'bodyweight', step: 5 },
  ],
  routines: [{ id: 'r', name: '가', items: [
    { exerciseId: 'a', sets: 2, reps: 12, weight: 40, rest: 90 }, { exerciseId: 'b', sets: 2, reps: 10, weight: null, rest: 90 },
  ] }],
  schedule: { mode: 'cycle', slots: [], nextSlotId: null, weekly: [], overrides: {}, countedRecordIds: [] },
  plans: [], usedPlanIds: [], gym: '',
}
const begin = () => { let n = 0; return start(state, 'r', [], new Date('2026-12-23T10:00:00Z'), () => `s${++n}`) }
const check = (a: Active, exercise: number, set: number) => completeSet(a, a.exercises[exercise].sets[set].id, 0)

test('쉬는 동안 다음 세트의 숫자를 알려 준다', () => {
  assert.equal(nextText(check(begin(), 0, 0)), '다음 40kg 12회')
})
test('운동을 마치면 다음 운동의 첫 세트 숫자를 알려 준다', () => {
  assert.equal(nextText(check(check(begin(), 0, 0), 0, 1)), '다음 10회')
})
test('두고 간 운동으로 돌아갈 때는 이름과 몇 세트부터인지 알려 준다', () => {
  let a = goTo(check(begin(), 0, 0), 1)
  a = check(check(a, 1, 0), 1, 1)
  assert.equal(a.current, 0)
  assert.equal(nextText(a), '다음 첫 운동, 2세트부터')
})
test('모두 마쳤으면 다음 글이 없다', () => {
  let a = begin()
  for (const [e, s] of [[0, 0], [0, 1], [1, 0], [1, 1]]) a = check(a, e, s)
  assert.equal(nextText(a), '')
})
test('지난번 무게는 바뀐 곳에서만 다시 쓴다', () => {
  assert.equal(lastText([{ weight: 40, reps: 10 }, { weight: 40, reps: 10 }, { weight: 35, reps: 9 }], 'weight'), '지난번 40kg 10, 10, 35kg 9회')
  assert.equal(lastText([{ weight: null, reps: 12 }, { weight: null, reps: 9 }], 'bodyweight'), '지난번 12, 9회')
})
test('지난 메모는 그 운동에 메모를 남긴 가장 최근 날의 것이다', () => {
  const day = (date: string, exerciseId: string, ...texts: string[]): RecordFile => ({
    id: date, kind: 'routine', date, startedAt: `${date}T10:00:00Z`, endedAt: `${date}T11:00:00Z`, gym: '', exercises: [],
    memos: texts.map((text) => ({ id: text, exerciseId, name: '운동', afterSet: 1, weight: null, reps: null, text })),
  })
  const records = [day('2026-12-09', 'a', '하나', '둘'), day('2026-12-02', 'a', '옛것'), day('2026-12-16', 'b', '다른 운동')]
  assert.deepEqual(pastMemo(records, 'a'), { date: '12월 9일', text: '하나\n둘' })
  assert.equal(pastMemo(records, 'c'), undefined)
})
test('시간은 한 시간부터 시를 붙인다', () => {
  assert.deepEqual([clock(5), clock(72), clock(3599), clock(3661)], ['0:05', '1:12', '59:59', '1:01:01'])
})
test('이름의 받침에 맞춰 을과 를을 붙인다', () => {
  assert.deepEqual(['하체', '등', 'A'].map(withObject), ['하체를', '등을', 'A를'])
})

test('기록이 없으면 처음 하는 운동이고, 무게만 없으면 지난번 횟수를 쓴다', () => {
  assert.equal(lastText(undefined, 'weight'), '처음 하는 운동')
  assert.equal(lastText([{ weight: null, reps: 10 }, { weight: null, reps: 9 }], 'weight'), '지난번 10, 9회')
})

test('시간으로 하는 운동은 초로 쓴다', () => {
  assert.equal(lastText([{ weight: null, reps: 50 }, { weight: null, reps: 30 }], 'time'), '지난번 50, 30초')
})
