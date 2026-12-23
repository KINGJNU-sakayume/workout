import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Activity, DayPlan } from '../../../packages/schedule/src/schedule.ts'
import {
  addExercises, addRoutine, changeStep, firstPart, moveItem, orderText, putExercise, removeItem, removeRoutine, renameRoutine, restoreItem, setItem, setWeekday,
} from '../src/domain/edit.ts'
import { todayExercises } from '../src/domain/numbers.ts'
import type { AppState, Exercise, RecordFile, RoutineItem } from '../src/domain/types.ts'

const r = (routineId: string): Activity => ({ kind: 'routine', routineId })
const run: Activity = { kind: 'run' }
const rest: DayPlan = { kind: 'rest' }
const exercise = (id: string, part: string): Exercise => ({ id, name: id, part, load: 'weight', step: 5 })
const item = (exerciseId: string, over: Partial<RoutineItem> = {}): RoutineItem => ({ exerciseId, sets: 3, reps: 12, weight: 40, rest: 90, ...over })
const state = (): AppState => ({
  exercises: [exercise('a', '가슴'), exercise('b', '등'), exercise('c', '등'), exercise('d', '팔')],
  routines: [{ id: 'r0', name: '하나', items: [item('a'), item('b'), item('c')] }, { id: 'r1', name: '둘', items: [item('d')] }],
  schedule: { mode: 'cycle', slots: [{ id: 's0', activity: r('r0') }, { id: 's1', activity: run }, { id: 's2', activity: r('r1') }], nextSlotId: 's1',
    weekly: [r('r0'), run, r('r1'), r('r0'), run, r('r1'), rest], overrides: { '2026-12-25': r('r1') }, countedRecordIds: [] },
  plans: [], usedPlanIds: [], gym: '',
})
const past: RecordFile = {
  id: 'x', kind: 'routine', routineId: 'r1', routineName: '둘', date: '2026-12-20', startedAt: '2026-12-20T10:00:00Z', endedAt: '2026-12-20T11:00:00Z', gym: '', memos: [],
  exercises: [{ exerciseId: 'd', name: 'd', load: 'weight', sets: [{ id: '1', weight: 15, reps: 9 }, { id: '2', weight: 15, reps: 8 }] }],
}
const ids = (s: AppState, routineId = 'r0') => s.routines.find((x) => x.id === routineId)!.items.map((i) => i.exerciseId)

test('새 루틴은 목록과 순서의 맨 끝에 들어가고 차례는 그대로다', () => {
  const next = addRoutine(state(), [past], { id: 'new', name: ' 어깨 ', exerciseIds: ['d', 'a'], slotId: 's9' })
  assert.deepEqual(next.routines.at(-1), { id: 'new', name: '어깨', items: [
    { exerciseId: 'd', sets: 2, reps: 9, weight: 15, rest: 90 }, // 지난번에 한 숫자
    { exerciseId: 'a', sets: 3, reps: 10, weight: null, rest: 90 }, // 해 본 적 없음
  ] })
  assert.deepEqual(next.schedule.slots.at(-1), { id: 's9', activity: r('new') })
  assert.equal(next.schedule.nextSlotId, 's1')
})

test('운동을 추가하면 맨 아래에 들어가고, 이미 있는 것은 두 번 넣지 않는다', () => {
  assert.deepEqual(ids(addExercises(state(), [], 'r0', ['d', 'b'])), ['a', 'b', 'c', 'd'])
})

test('뺀 운동을 되돌리면 원래 자리에 원래 숫자로 돌아온다', () => {
  const before = state()
  const removed = removeItem(before, 'r0', 'b')
  assert.deepEqual(ids(removed), ['a', 'c'])
  assert.deepEqual(restoreItem(removed, 'r0', before.routines[0].items[1], 1), before)
})

test('되돌리기 전에 같은 운동을 다시 넣었으면 두 개가 되지 않는다', () => {
  const before = state()
  const again = addExercises(removeItem(before, 'r0', 'b'), [], 'r0', ['b'])
  assert.deepEqual(ids(restoreItem(again, 'r0', before.routines[0].items[1], 1)), ['a', 'c', 'b'])
})

test('운동의 순서를 옮긴다', () => {
  assert.deepEqual(ids(moveItem(state(), 'r0', 'a', 2)), ['b', 'c', 'a'])
  assert.deepEqual(ids(moveItem(state(), 'r0', 'c', 0)), ['c', 'a', 'b'])
})

test('루틴의 숫자는 1세트, 1회, 10초, 0보다 큰 무게 아래로 내려가지 않는다', () => {
  const low = setItem(state(), 'r0', 'a', { sets: 0, reps: 0, rest: 0, weight: 0 })
  assert.deepEqual(low.routines[0].items[0], item('a', { sets: 1, reps: 1, rest: 10, weight: 40 }))
  assert.deepEqual(setItem(state(), 'r0', 'a', { weight: 45 }).routines[0].items[0], item('a', { weight: 45 }))
  assert.deepEqual(setItem(state(), 'r0', 'a', { weight: 45 }).routines[0].items[1], item('b'))
})

test('이름은 앞뒤 빈칸을 지워 저장하고 연결은 그대로다', () => {
  const next = renameRoutine(state(), 'r0', ' 셋 ')
  assert.equal(next.routines[0].name, '셋')
  assert.deepEqual(next.schedule, state().schedule)
})

test('루틴을 삭제하면 순서에서 빠지고 요일은 휴식이 되며, 운동은 남는다', () => {
  const next = removeRoutine(state(), 'r1')
  assert.deepEqual(next.routines.map((x) => x.id), ['r0'])
  assert.deepEqual(next.schedule.slots.map((s) => s.id), ['s0', 's1'])
  assert.deepEqual(next.schedule.weekly[2], rest)
  assert.deepEqual(next.schedule.overrides, {})
  assert.equal(next.exercises.length, 4)
})

test('요일 하나만 바꾼다', () => {
  const next = setWeekday(state(), 2, rest)
  assert.deepEqual(next.schedule.weekly, [r('r0'), run, rest, r('r0'), run, r('r1'), rest])
})

test('순서를 한 줄로 쓴다', () => {
  assert.equal(orderText(state()), '하나 → 러닝 → 둘')
  const weekly = state()
  weekly.schedule.mode = 'weekly'
  assert.equal(orderText(weekly), '월 하나, 화 러닝, 수 둘, 목 하나, 금 러닝, 토 둘, 일 휴식')
})

test('운동을 새로 넣으면 맨 끝, 고치면 그 자리다. 맨몸이 되면 무게를 쓰지 않는다', () => {
  const added = putExercise(state(), exercise('e', '등'))
  assert.equal(added.exercises.at(-1)!.id, 'e')
  const edited = putExercise(state(), { ...exercise('a', '가슴'), load: 'bodyweight' })
  assert.equal(edited.exercises[0].load, 'bodyweight')
  assert.equal(edited.exercises.length, 4)
  assert.deepEqual(todayExercises(edited, 'r0', [], '2026-12-23').list[0].sets, Array(3).fill({ weight: null, reps: 12 }))
})

test('운동 추가는 루틴에 가장 많은 부위로 시작한다', () => {
  const s = state()
  assert.equal(firstPart(s, s.routines[0].items.map((i) => i.exerciseId)), '등')
  assert.equal(firstPart(s, []), '가슴')
})

test('무게 간격은 정한 값 사이를 오가고 끝에서 멈춘다', () => {
  assert.equal(changeStep(5, -1), 2.5)
  assert.equal(changeStep(5, 1), 10)
  assert.equal(changeStep(1, -1), 1)
  assert.equal(changeStep(20, 1), 20)
})

test('다섯 루틴을 만들어 순서에 넣는다', () => {
  let s = state()
  s.routines = []; s.schedule.slots = []; s.schedule.nextSlotId = null
  for (const [i, name] of ['가', '나', '다', '라', '마'].entries()) s = addRoutine(s, [], { id: `n${i}`, name, exerciseIds: ['a'], slotId: `z${i}` })
  assert.equal(orderText(s), '가 → 나 → 다 → 라 → 마')
  assert.equal(s.schedule.nextSlotId, 'z0')
})
