import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { cardioText, CARDIO, dialValue, kilometers, stepDial, withCardio, withDial } from '../src/domain/cardio.ts'
import { addExercises, setItem, SHELVES, PARTS } from '../src/domain/edit.ts'
import { typed, valueOf } from '../src/domain/keypad.ts'
import { describe, todayExercises } from '../src/domain/numbers.ts'
import { lastText, leftClock, nextText } from '../src/domain/text.ts'
import type { AppState, RecordFile, SetNumbers } from '../src/domain/types.ts'
import {
  awaitsDistance, beginNow, cancelTimer, changeTimer, completeSet, finish, finishTimer, goTo, missingField, READY, setDistance, setNumbers, settleTimer, start, startTimer, startRun, uncheckSet,
  type Active,
} from '../src/domain/workout.ts'

const base = withCardio(JSON.parse(readFileSync(new URL('../src/seed.json', import.meta.url), 'utf8')) as AppState)
const [cycle, incline, , run] = CARDIO
const now = new Date(2026, 11, 24, 19, 0)
const T = now.getTime()
const MIN = 60_000
let n = 0
const id = () => `s${++n}`
/** 사이클, 푸시업 2세트, 인클라인. */
const state: AppState = { ...base, routines: [{ id: 'r', name: '이름', items: [
  { exerciseId: cycle.id, sets: 1, reps: 300, weight: null, rest: 0 },
  { exerciseId: 'push-up', sets: 2, reps: 10, weight: null, rest: 60 },
  { exerciseId: incline.id, sets: 1, reps: 1200, weight: null, rest: 0, incline: 10, speed: 5 },
] }] }
const begin = (s = state, records: RecordFile[] = []) => start(s, 'r', records, now, id)
const set = (a: Active, i: number) => a.exercises[i].sets[0]
const recordWith = (exerciseId: string, numbers: SetNumbers): RecordFile => ({
  id: id(), kind: 'routine', routineId: 'r', routineName: '이름', date: '2026-12-20', startedAt: '2026-12-20T10:00:00Z', endedAt: '2026-12-20T11:00:00Z', gym: '', memos: [],
  exercises: [{ exerciseId, name: '', load: 'cardio', sets: [{ id: id(), ...numbers }] }],
})

test('네 운동을 한 번만 더하고, 이름을 바꾼 것은 그대로 둔다', () => {
  assert.equal(base.exercises.filter((e) => e.load === 'cardio').length, 4)
  assert.equal(withCardio(base), base)
  assert.deepEqual([SHELVES.at(-1), PARTS.includes('유산소')], ['유산소', false])
})

test('−와 +는 정한 크기만큼 바꾸고 범위를 넘지 않는다', () => {
  const set: SetNumbers = { weight: null, reps: 60, incline: 0, speed: 5.2 }
  assert.deepEqual([stepDial(incline, set, 'incline', -1).incline, stepDial(incline, set, 'incline', 1).incline], [0, 0.5])
  assert.equal(stepDial(incline, set, 'speed', 1).speed, 5.3)
  assert.deepEqual([stepDial(incline, set, 'minutes', -1).reps, withDial(set, 'minutes', 99).reps, stepDial(incline, withDial(set, 'minutes', 99), 'minutes', 1).reps], [60, 5940, 5940])
  assert.equal(dialValue(set, 'minutes'), 1)
})

test('글로 쓸 때 비어 있는 값은 뺀다', () => {
  assert.equal(cardioText({ weight: null, reps: 1200, incline: 10, speed: 5 }), '10%, 5.0km/h, 20분')
  assert.equal(cardioText({ weight: null, reps: 300, distance: 2 }), '5분, 2.0km')
  assert.equal(cardioText({ weight: null, reps: 300, distance: null }), '5분')
  assert.equal(leftClock(65 * 60 + 5), '65:05')
  assert.equal(lastText([{ weight: null, reps: 300, distance: 2 }], 'cardio'), '지난번 5분, 2.0km')
})

test('경사만 0을 쓸 수 있다', () => {
  assert.deepEqual([valueOf('0', 'incline'), valueOf('', 'incline'), valueOf('.', 'incline'), valueOf('0', 'speed'), valueOf('0.0', 'distance')], [0, null, null, null, null])
  assert.deepEqual([typed('10', '10,5', 'incline'), typed('99', '999', 'minutes'), typed('9', '9.4', 'speed'), typed('2', '2.', 'minutes')], ['10.5', '99', '9.4', '2'])
})

test('거리는 적은 것, 없으면 속도 × 시간이다', () => {
  assert.equal(kilometers({ weight: null, reps: 1800, speed: 10 }), 5)
  assert.equal(kilometers({ weight: null, reps: 300, distance: 2.1 }), 2.1)
  assert.equal(kilometers({ weight: null, reps: 300 }), null)
})

test('숫자는 계획, 지난번, 루틴 순서로 고르고 거리는 새로 묻는다', () => {
  const at = (records: RecordFile[], plans: AppState['plans'] = []) => todayExercises({ ...state, plans }, 'r', records, '2026-12-24').list.map(describe)
  assert.deepEqual(at([]), ['5분', '10회 2세트', '10%, 5.0km/h, 20분'])
  const last = [recordWith(incline.id, { weight: null, reps: 900, incline: 12, speed: 4.5 }), recordWith(cycle.id, { weight: null, reps: 360, distance: 2 })]
  assert.deepEqual(at(last), ['6분', '10회 2세트', '12%, 4.5km/h, 15분'])
  const plan = { id: 'p', routineId: 'r', approvedAt: '2026-12-23T00:00:00Z', routineExerciseIds: [incline.id], exercises: [{ exerciseId: incline.id, sets: [{ weight: null, reps: 1500, incline: 8, speed: 5.5 }] }] }
  assert.equal(at(last, [plan])[2], '8%, 5.5km/h, 25분')
})

test('루틴에 더하면 한 세트이고 처음 속도와 경사는 비어 있다', () => {
  const added = addExercises({ ...state, routines: [{ id: 'r', name: '', items: [] }] }, [], 'r', [incline.id])
  assert.deepEqual(added.routines[0].items, [{ exerciseId: incline.id, sets: 1, rest: 0, weight: null, reps: 1200, incline: null, speed: null }])
  assert.deepEqual(setItem(added, 'r', incline.id, { reps: 30, speed: 5 }).routines[0].items[0], { exerciseId: incline.id, sets: 1, rest: 0, weight: null, reps: 60, incline: null, speed: 5 })
})

test('경사와 속도를 정하기 전에는 시작할 수 없다', () => {
  let a = goTo(begin({ ...state, routines: [{ ...state.routines[0], items: state.routines[0].items.map(({ incline: _, speed: __, ...i }) => i) }] }), 2)
  const { id } = set(a, 2)
  assert.equal(missingField(a.exercises[2], set(a, 2)), 'incline')
  assert.equal(startTimer(a, id, T), a)
  a = setNumbers(a, id, { ...set(a, 2), incline: 0 })
  assert.equal(missingField(a.exercises[2], set(a, 2)), 'speed')
  a = setNumbers(a, id, { ...set(a, 2), speed: 5 })
  assert.deepEqual(startTimer(a, id, T).timer, { setId: id, startedAt: T + READY, endsAt: T + READY + 20 * MIN })
})

test('시간이 지나면 그때 끝난 것으로 적고, 쉬지 않고 다음으로 간다', () => {
  let a = goTo(begin(), 2)
  a = startTimer(a, set(a, 2).id, T - READY)
  assert.equal(settleTimer(a, T + 19 * MIN), a)
  const done = settleTimer(a, T + 500 * MIN)
  assert.deepEqual([set(done, 2).done, set(done, 2).doneAt, set(done, 2).reps, done.timer, done.rest, done.current], [true, T + 20 * MIN, 1200, undefined, undefined, 0])
})

test('일찍 마치면 한 시간만큼, 1분이 안 됐으면 1분으로 적는다', () => {
  let a = goTo(begin(), 2)
  a = startTimer(a, set(a, 2).id, T - READY)
  assert.equal(set(finishTimer(a, T + 12 * MIN), 2).reps, 720)
  assert.equal(set(finishTimer(a, T + 5000), 2).reps, 60)
})

test('1분씩 바꾸면 끝나는 시각과 적힌 시간이 함께 바뀐다', () => {
  let a = begin()
  a = startTimer(a, set(a, 0).id, T - READY)
  const more = changeTimer(a, 60, T + MIN)
  assert.deepEqual([more.timer!.endsAt, set(more, 0).reps, more.timer!.startedAt], [T + 6 * MIN, 360, T])
  assert.equal(changeTimer(a, -60, T + 4.5 * MIN), a)
  assert.equal(changeTimer(a, 6000, T + MIN).timer!.endsAt, T + 99 * MIN)
  assert.equal(changeTimer(a, 60, T + 5 * MIN), a)
})

test('하는 중에는 다른 유산소를 시작할 수 없고, 다른 운동은 할 수 있다', () => {
  let a = begin()
  a = startTimer(a, set(a, 0).id, T - READY)
  const away = goTo(a, 2)
  assert.equal(startTimer(away, set(a, 2).id, T - READY), away)
  const pushed = completeSet(goTo(a, 1), a.exercises[1].sets[0].id, T + MIN)
  assert.deepEqual([pushed.exercises[1].sets[0].done, pushed.timer, pushed.current], [true, a.timer, 1])
  // 다른 운동을 보고 있을 때 끝나면 화면은 옮기지 않는다.
  const ended = settleTimer(pushed, T + 6 * MIN)
  assert.deepEqual([set(ended, 0).done, ended.current, ended.rest], [true, 1, pushed.rest])
})

test('사이클은 끝난 뒤 거리를 묻고, 답하면 다음 운동으로 간다', () => {
  let a = begin()
  a = finishTimer(startTimer(a, set(a, 0).id, T - READY), T + 5 * MIN)
  assert.deepEqual([a.current, awaitsDistance(a.exercises[0])], [0, true])
  const told = setDistance(a, set(a, 0).id, 2.1)
  assert.deepEqual([told.current, set(told, 0).distance, awaitsDistance(told.exercises[0])], [1, 2.1, false])
  assert.equal(finish(told, now)!.exercises[0].sets[0].distance, 2.1)
  assert.ok(!('distance' in finish(setDistance(a, set(a, 0).id, null), now)!.exercises[0].sets[0]))
  // 답하지 않고 다음 운동을 하면 비워 둔다.
  const next = completeSet(goTo(a, 1), a.exercises[1].sets[0].id, T + 6 * MIN)
  assert.equal(set(next, 0).distance, null)
  assert.equal(awaitsDistance(uncheckSet(told, set(told, 0).id).exercises[0]), false)
})

test('유산소는 세트 완료로 마치지 않고, 앞의 쉬는 시간은 시작하면 끝난다', () => {
  let a = begin()
  assert.equal(completeSet(a, set(a, 0).id, T), a)
  a = completeSet(goTo(a, 1), a.exercises[1].sets[0].id, T)
  assert.ok(a.rest)
  assert.equal(startTimer(goTo(a, 2), set(a, 2).id, T - READY).rest, undefined)
  assert.equal(nextText({ ...goTo(a, 2), rest: undefined }), '다음 10%, 5.0km/h, 20분')
})

test('하는 중에 끝내면 한 시간과 경사, 속도를 기록에 남긴다', () => {
  let a = goTo(begin(), 2)
  a = startTimer(a, set(a, 2).id, T - READY)
  const record = finish(a, new Date(T + 12 * MIN))!
  assert.deepEqual(record.exercises, [{ exerciseId: incline.id, name: '인클라인 걷기', load: 'cardio', sets: [{ id: set(a, 2).id, weight: null, reps: 720, incline: 10, speed: 5 }] }])
})

test('러닝 날은 실내 달리기 하나이고, 루틴 없이 러닝으로 적는다', () => {
  const first = startRun(state, [], now, id, '러닝')!
  assert.deepEqual([first.kind, first.exercises.length, set(first, 0).reps, set(first, 0).speed], ['run', 1, 1800, null])
  let a = startRun(state, [{ ...recordWith(run.id, { weight: null, reps: 1920, speed: 9.4 }), kind: 'run' }], now, id, '러닝')!
  a = finishTimer(startTimer(a, set(a, 0).id, T - READY), T + 32 * MIN)
  const record = finish(a, new Date(T + 33 * MIN))!
  assert.deepEqual([record.kind, record.routineId, record.exercises[0].sets[0].speed], ['run', undefined, 9.4])
})

test('3초를 세는 동안 취소하거나 운동을 끝내면 하지 않은 것이다', () => {
  const a = goTo(begin(), 2)
  const ready = startTimer(a, set(a, 2).id, T)
  assert.deepEqual(cancelTimer(ready, T + 1000), a)
  assert.equal(finishTimer(ready, T + 1000).exercises[2].sets[0].done, false)
  assert.equal(finish(ready, new Date(T + 1000)), null)
  assert.equal(cancelTimer(ready, T + READY), ready)
})

test('세는 동안 누르면 그때부터 정한 시간만큼 한다. 시작한 뒤에는 바뀌지 않는다', () => {
  const a = goTo(begin(), 2)
  const ready = startTimer(a, set(a, 2).id, T)
  const now = beginNow(ready, T + 1200)
  assert.deepEqual([now.timer, set(now, 2).reps], [{ setId: set(a, 2).id, startedAt: T + 1200, endsAt: T + 1200 + 20 * MIN }, 1200])
  assert.equal(beginNow(now, T + 1300), now)
  assert.equal(beginNow(a, T), a)
})

test('빈 값에서 처음 뜨는 숫자: 경사 4%, 걷기 3.0km/h, 달리기 8.0km/h', () => {
  const empty: SetNumbers = { weight: null, reps: 1200, incline: null, speed: null }
  const first = (id: string, dial: 'incline' | 'speed', by: 1 | -1 = 1) => dialValue(stepDial(CARDIO.find((c) => c.id === id)!, empty, dial, by), dial)
  assert.deepEqual([first('incline-walk', 'incline'), first('incline-walk', 'incline', -1), first('incline-walk', 'speed'), first('indoor-walk', 'speed'), first('indoor-run', 'speed')], [4, 4, 3, 3, 8])
})

test('예전 처음 값이 저장된 운동도 새 값에서 시작한다', () => {
  const saved = { ...CARDIO.find((c) => c.id === 'incline-walk')!, start: { reps: 1200, incline: 10, speed: 5 } }
  const empty: SetNumbers = { weight: null, reps: 1200, incline: null, speed: null }
  assert.deepEqual([stepDial(saved, empty, 'incline', 1).incline, stepDial(saved, empty, 'speed', 1).speed], [4, 3])
})
