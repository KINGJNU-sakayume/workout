import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { planDays } from '../../../packages/schedule/src/schedule.ts'
import { describe, todayExercises } from '../src/domain/numbers.ts'
import type { AppState, Load, Plan, RecordFile, SetNumbers } from '../src/domain/types.ts'

const exercise = (id: string, load: Load = 'weight') => ({ id, name: id, part: '하체', load, step: 5 })
const item = (exerciseId: string, weight: number | null = 30) => ({ exerciseId, sets: 3, reps: 12, weight, rest: 90 })
const state = (over: Partial<AppState> = {}): AppState => ({
  exercises: [exercise('a'), exercise('b'), exercise('c')],
  routines: [{ id: 'r', name: '루틴', items: [item('a'), item('b')] }],
  schedule: { mode: 'cycle', slots: [], nextSlotId: null, weekly: [], overrides: {}, countedRecordIds: [] },
  plans: [], usedPlanIds: [], gym: '', ...over,
})
const plan = (id: string, weight: number, over: Partial<Plan> = {}): Plan => ({
  id, routineId: 'r', approvedAt: '2026-12-23T09:00:00Z', routineExerciseIds: ['a', 'b'],
  exercises: [{ exerciseId: 'a', sets: [{ weight, reps: 12 }, { weight, reps: 12 }] }], ...over,
})
const record = (date: string, exerciseId: string, sets: SetNumbers[], startedAt = `${date}T10:00:00Z`): RecordFile => ({
  id: `${date}-${exerciseId}`, kind: 'routine', routineId: 'other', routineName: '다른 루틴', date, startedAt, endedAt: startedAt,
  gym: '', memos: [], exercises: [{ exerciseId, name: exerciseId, load: 'weight', sets: sets.map((s, i) => ({ ...s, id: `${i}` })) }],
})
const last = record('2026-12-16', 'a', [{ weight: 35, reps: 10 }, { weight: 35, reps: 9 }])
const weights = (s: AppState, records: RecordFile[] = []) =>
  todayExercises(s, 'r', records, '2026-12-23').list.map((e) => [e.exercise.id, e.sets[0].weight])

test('숫자는 쓰지 않은 계획, 지난번 숫자, 루틴 숫자 순서로 고른다', () => {
  const s = state({ plans: [plan('p', 40)] })
  assert.deepEqual(weights(s, [last]), [['a', 40], ['b', 30]])
  assert.equal(todayExercises(s, 'r', [last], '2026-12-23').planId, 'p')
  assert.deepEqual(weights({ ...s, usedPlanIds: ['p'] }, [last]), [['a', 35], ['b', 30]])
  assert.deepEqual(weights({ ...s, usedPlanIds: ['p'] }), [['a', 30], ['b', 30]])
})

test('지난번 숫자는 세트마다 쓰고, 세트 수는 루틴을 따른다', () => {
  assert.deepEqual(todayExercises(state(), 'r', [last], '2026-12-23').list[0].sets,
    [{ weight: 35, reps: 10 }, { weight: 35, reps: 9 }, { weight: 35, reps: 9 }])
})

test('지난번은 가장 최근 기록이다. 저장된 순서와 상관없다', () => {
  const newer = record('2026-12-20', 'a', [{ weight: 50, reps: 8 }])
  assert.deepEqual(weights(state(), [newer, last])[0], ['a', 50])
  assert.deepEqual(weights(state(), [last, newer])[0], ['a', 50])
})

test('같은 루틴의 계획이 둘이면 나중에 승인한 것만 쓴다', () => {
  const plans = [plan('new', 45, { approvedAt: '2026-12-23T10:00:00Z' }), plan('old', 40)]
  assert.deepEqual(weights(state({ plans }))[0], ['a', 45])
  assert.deepEqual(weights(state({ plans, usedPlanIds: ['new'] }))[0], ['a', 30])
})

test('날짜가 앞날인 계획은 아직 쓰지 않는다', () => {
  assert.deepEqual(weights(state({ plans: [plan('p', 40, { date: '2026-12-25' })] }))[0], ['a', 30])
  assert.deepEqual(weights(state({ plans: [plan('p', 40, { date: '2026-12-23' })] }))[0], ['a', 40])
})

test('승인한 뒤 루틴에서 뺀 운동은 나오지 않고, 계획에만 있던 운동은 맨 아래에 나온다', () => {
  const p = plan('p', 40, { exercises: [
    { exerciseId: 'c', sets: [{ weight: 20, reps: 10 }] },
    { exerciseId: 'a', sets: [{ weight: 40, reps: 12 }] },
    { exerciseId: 'b', sets: [{ weight: 40, reps: 12 }] },
  ] })
  const routines = [{ id: 'r', name: '루틴', items: [item('b')] }]
  assert.deepEqual(weights(state({ plans: [p], routines })), [['b', 40], ['c', 20]])
})

test('규칙과 한 줄 말은 계획에 있을 때만 있다', () => {
  const rule = { set: 2, below: 10, weight: 35, reps: 10 }
  const p = plan('p', 40, { exercises: [{ exerciseId: 'a', sets: [{ weight: 40, reps: 12 }], rest: 60, rule, note: '천천히' }] })
  const [a, b] = todayExercises(state({ plans: [p] }), 'r', [], '2026-12-23').list
  assert.deepEqual([a.rule, a.note, a.rest], [rule, '천천히', 60])
  assert.deepEqual([b.rule, b.note, b.rest], [undefined, undefined, 90])
})

test('목록의 숫자 글', () => {
  const sets = (weight: number | null) => Array(3).fill({ weight, reps: 12 })
  assert.equal(describe({ exercise: exercise('a'), sets: sets(40), rest: 90 }), '40 kg, 12회 3세트')
  assert.equal(describe({ exercise: exercise('a'), sets: sets(null), rest: 90 }), '12회 3세트')
  assert.equal(describe({ exercise: exercise('a', 'bodyweight'), sets: sets(40), rest: 90 }), '12회 3세트')
})

test('처음 넣는 데이터는 서로 맞고 무게가 비어 있다', () => {
  const seed: AppState = JSON.parse(readFileSync(new URL('../src/seed.json', import.meta.url), 'utf8'))
  const ids = new Set(seed.exercises.map((e) => e.id))
  assert.equal(ids.size, seed.exercises.length)
  for (const routine of seed.routines) for (const i of routine.items) {
    assert.ok(ids.has(i.exerciseId), i.exerciseId)
    assert.equal(i.weight, null)
  }
  assert.deepEqual(planDays(seed.schedule, '2026-12-23', 4).map((d) => d.plan.kind === 'routine' ? d.plan.routineId : d.plan.kind),
    [seed.routines[0].id, 'run', seed.routines[1].id, seed.routines[0].id])
})
