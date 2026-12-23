import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { addExercises, removeItem, removeRoutine } from '../src/domain/edit.ts'
import { applyPlans, readApproved, type Approved, type HubSet } from '../src/domain/hubPlan.ts'
import { todayExercises } from '../src/domain/numbers.ts'
import type { AppState, RecordFile } from '../src/domain/types.ts'
import { withCardio } from '../src/domain/cardio.ts'
import { finish, completeSet, start } from '../src/domain/workout.ts'
import { isState } from '../src/files.ts'

const seed = withCardio(JSON.parse(readFileSync(new URL('../src/seed.json', import.meta.url), 'utf8')) as AppState)
const routine = seed.routines[1]
const TODAY = '2026-12-24'
const load = (id: string) => seed.exercises.find((e) => e.id === id)!
const three = (weight: number | null, reps: number): HubSet[] => Array.from({ length: 3 }, () => ({ weight, reps }))
const item = (id: string, sets: HubSet[], more = {}) => ({ exercise_id: id, name: load(id).name, load: load(id).load, sets, rest: 90, ...more })
const before = routine.items.map((i) => item(i.exerciseId, three(20, 10)))
const [first, second, third] = routine.items.map((i) => i.exerciseId)
let made = 0
const approved = (exercises: object[], more: Partial<Approved> = {}, plan = {}): Approved => ({
  key: `claude:mcp-${String(++made).padStart(4, '0')}`, approvedAt: `2026-12-24T10:00:${String(made).padStart(2, '0')}.000Z`,
  payload: { routine_id: routine.id, routine_name: routine.name, before, exercises, ...plan }, ...more,
})
const ids = (state: AppState) => state.routines.find((r) => r.id === routine.id)!.items.map((i) => i.exerciseId)
const shown = (state: AppState, records: RecordFile[] = []) => todayExercises(state, routine.id, records, TODAY).list

test('승인한 숫자와 구성이 루틴에 저장되고, 다음에 그 숫자로 시작한다', () => {
  const sets = [{ weight: 45, reps: 12 }, { weight: 45, reps: 12 }, { weight: 40, reps: 10 }, { weight: 40, reps: 10 }]
  const { state, results } = applyPlans(seed, [approved([item(second, sets, { rest: 120, note: '한 칸 올려요.', rule: { set: 1, below: 8, weight: 35, reps: 10 } }), item(first, three(16, 12))])])
  assert.deepEqual(results.map((r) => r.result), ['applied'])
  assert.deepEqual(ids(state), [second, first], '순서도 바뀌고 빠진 운동은 빠진다')
  assert.deepEqual(state.routines.find((r) => r.id === routine.id)!.items[0], { exerciseId: second, sets: 4, reps: 12, weight: 45, rest: 120 })
  const [now] = shown(state)
  assert.deepEqual(now.sets, sets)
  assert.equal(now.note, '한 칸 올려요.')
  assert.equal(now.rest, 120)
  assert.deepEqual(now.rule, { set: 1, below: 8, weight: 35, reps: 10 })
  assert.ok(isState(JSON.parse(JSON.stringify(state))))
  assert.equal(seed.plans.length, state.plans.length - 1, '받은 상태는 그대로다')
})

test('지난번에 한 숫자보다 새 계획이 먼저다', () => {
  let a = start(seed, routine.id, [], new Date('2026-12-20T10:00:00Z'), (() => { let n = 0; return () => `s${++n}` })())
  a = { ...a, exercises: a.exercises.map((e) => ({ ...e, sets: e.sets.map((s) => ({ ...s, weight: s.weight ?? 20 })) })) }
  a = completeSet(a, a.exercises[0].sets[0].id, Date.parse('2026-12-20T10:01:00Z'))
  const record = finish(a, new Date('2026-12-20T10:02:00Z'))!
  const { state } = applyPlans(seed, [approved([item(first, three(99, 5))])])
  assert.deepEqual(shown(state, [record])[0].sets, three(99, 5))
})

test('같은 계획을 두 번 받아도 한 번만 적용한다', () => {
  const plan = approved([item(first, three(16, 12))])
  const once = applyPlans(seed, [plan]).state
  const edited = addExercises(once, [], routine.id, [second])
  const twice = applyPlans(edited, [plan, plan])
  assert.equal(twice.state, edited)
  assert.deepEqual(twice.results.map((r) => r.result), ['applied', 'applied'])
  assert.equal(twice.results[0].planId, once.plans.at(-1)!.id)
  assert.match(once.plans.at(-1)!.id, /^lh-[A-Za-z0-9_-]+$/)
})

test('여러 개는 받은 순서가 아니라 승인한 순서로 적용한다', () => {
  const early = approved([item(first, three(10, 10))])
  const late = approved([item(first, three(20, 10))])
  assert.equal(shown(applyPlans(seed, [late, early]).state)[0].sets[0].weight, 20)
})

test('제안한 뒤 앱에서 넣은 운동은 맨 뒤에 남고, 뺀 운동은 되살리지 않는다', () => {
  const added = seed.exercises.find((e) => e.load !== 'cardio' && !routine.items.some((i) => i.exerciseId === e.id))!.id
  const mine = addExercises(removeItem(seed, routine.id, second), [], routine.id, [added])
  const { state } = applyPlans(mine, [approved([item(third, three(20, 10)), item(second, three(20, 10)), item(first, three(16, 12))])])
  assert.deepEqual(ids(state), [third, first, added])
  assert.deepEqual(shown(state).map((e) => e.exercise.id), [third, first, added])
})

test('앞 계획이 뺀 운동은 나중에 승인한 계획이 다시 넣을 수 있다', () => {
  const { state } = applyPlans(seed, [approved([item(first, three(16, 12))]), approved([item(first, three(16, 12)), item(second, three(30, 10))])])
  assert.deepEqual(ids(state), [first, second])
})

test('새 운동은 운동 목록에도 들어가고, 같은 이름이 이미 있으면 그것을 쓴다', () => {
  const fresh = (id: string, name: string) => ({ exercise_id: id, name, load: 'weight', sets: three(12, 12), rest: 60, new: { part: '하체', step: 2.5 } })
  const { state } = applyPlans(seed, [approved([fresh('lh-abc', '가상 런지'), item(first, three(16, 12))])])
  assert.deepEqual(state.exercises.at(-1), { id: 'lh-abc', name: '가상 런지', part: '하체', load: 'weight', step: 2.5 })
  assert.deepEqual(shown(state)[0].sets, three(12, 12))
  const again = applyPlans(state, [approved([fresh('lh-other', '가상런지')])]).state
  assert.equal(again.exercises.length, state.exercises.length)
  assert.deepEqual(ids(again), ['lh-abc'])
})

test('유산소는 한 번이고 분 단위로 맞춘다. 맨몸에는 무게를 넣지 않는다', () => {
  const body = seed.exercises.find((e) => e.load === 'bodyweight')!.id
  const { state } = applyPlans(seed, [approved([item('incline-walk', [{ weight: null, reps: 1210, incline: 8, speed: 5.5 }], { rest: 0 }), item(body, three(null, 12))])])
  assert.deepEqual(state.routines.find((r) => r.id === routine.id)!.items[0], { exerciseId: 'incline-walk', sets: 1, rest: 0, weight: null, reps: 1200, incline: 8, speed: 5.5 })
  assert.deepEqual(shown(state)[1].sets, three(null, 12))
})

test('무게 종류가 그사이 바뀐 운동은 지금 것을 그대로 둔다', () => {
  const changed: AppState = { ...seed, exercises: seed.exercises.map((e) => (e.id === first ? { ...e, load: 'time' } : e)) }
  const { state } = applyPlans(changed, [approved([item(first, three(16, 12)), item(second, three(30, 10))])])
  assert.deepEqual(state.routines.find((r) => r.id === routine.id)!.items[0], routine.items[0])
  assert.ok(!state.plans.at(-1)!.exercises.some((e) => e.exerciseId === first))
})

test('지운 루틴의 계획은 돌려보내고, 모양이 틀린 계획은 저장하지 않는다', () => {
  const gone = applyPlans(removeRoutine(seed, routine.id), [approved([item(first, three(16, 12))])])
  assert.deepEqual(gone.results.map((r) => r.result), ['gone'])
  for (const bad of [
    approved([]), approved([{ exercise_id: first }]), approved([item(first, [])]), approved([item(first, three(NaN, 12))]), approved([item(first, three(-1, 12))]),
    approved([item(first, [{ weight: 10, reps: 0 }])]), approved([item(first, three(10, 10), { rest: 'x' })]), approved([item(first, three(10, 10), { rule: { set: 1 } })]),
    approved([item(first, three(10, 10), { note: 3 })]), approved([item(first, three(10, 10)), item(first, three(10, 10))]), approved([item(first, three(10, 10))], {}, { before: 'x' }),
    approved([item(first, three(10, 10))], { approvedAt: '언젠가' }), { key: 'x', approvedAt: '', payload: null } as unknown as Approved,
  ]) {
    const { state, results } = applyPlans(seed, [bad])
    assert.equal(state, seed, JSON.stringify(bad))
    assert.deepEqual(results.map((r) => r.result), ['invalid'])
  }
})

test('카드에서 고친 것이 있으면 그것을 쓴다', () => {
  const candidate = { payload: { from: '제안' } }
  const list = { candidates: [
    { key: 'claude:mcp-a', approved_at: '2026-12-24T10:00:00Z', candidate, final_candidate: { payload: { from: '수정' } } },
    { key: 'claude:mcp-b', approved_at: '2026-12-24T10:00:00Z', candidate, final_candidate: null },
  ] }
  assert.deepEqual(readApproved(list).map((a) => a.payload), [{ from: '수정' }, { from: '제안' }])
  assert.deepEqual(readApproved({ error: 'x' }), [])
})
