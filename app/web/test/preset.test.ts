// 루틴 탭에서 미리 정해 두는 러닝 구간과 따로 하는 유산소
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { withCardio } from '../src/domain/cardio.ts'
import { applyPlans } from '../src/domain/hubPlan.ts'
import { hubSummary } from '../src/domain/hubSummary.ts'
import { addSection, clearSolo, moveSection, removeSection, restoreSection, runText, setSection, setSolo, soloList, soloText } from '../src/domain/preset.ts'
import { goalView } from '../src/domain/run.ts'
import { soloView } from '../src/domain/solo.ts'
import { todayExercises } from '../src/domain/numbers.ts'
import type { AppState, RecordFile } from '../src/domain/types.ts'
import { startCardio, startRun } from '../src/domain/workout.ts'
import { isState } from '../src/files.ts'

const seed = withCardio(JSON.parse(readFileSync(new URL('../src/seed.json', import.meta.url), 'utf8')) as AppState)
let n = 0
const id = () => `p${n++}`
const now = new Date('2026-12-24T10:00:00Z')
const WALK = { name: '걷기', weight: null, reps: 300, speed: 3 }
const RUN = { name: '달리기', weight: null, reps: 1200, speed: 8.5 }
/** 3.0km/h 5분, 8.5km/h 20분, 3.0km/h 5분. */
const preset = (): AppState => ({ ...seed, runSections: [{ id: 'a', ...WALK }, { id: 'b', ...RUN }, { id: 'c', ...WALK }] })
const record = (kind: RecordFile['kind'], exerciseId: string, reps: number, speed: number): RecordFile => ({
  id: id(), kind, date: '2026-12-20', startedAt: '2026-12-20T10:00:00Z', endedAt: '2026-12-20T11:00:00Z', gym: '', memos: [],
  exercises: [{ exerciseId, name: '', load: 'cardio', sets: [{ id: id(), weight: null, reps, speed, incline: 2 }] }],
})
const ran = (state: AppState, records: RecordFile[] = []) => startRun(state, records, now, id, '러닝')!.exercises[0].sets.map(({ name, reps, speed }) => [name, reps / 60, speed])

test('정해 둔 구간이 지난번 러닝보다 먼저이고, 클로드의 목표는 그보다 먼저다', () => {
  const last = [record('run', 'indoor-run', 1800, 9)]
  assert.deepEqual(ran(preset(), last), [['걷기', 5, 3], ['달리기', 20, 8.5], ['걷기', 5, 3]])
  assert.deepEqual(ran(seed, last), [[undefined, 30, 9]])
  const goal = applyPlans(preset(), [{ key: 'k:g', type: 'run_plan', approvedAt: '2026-12-24T01:00:00Z', payload: { sections: [{ name: '달리기', seconds: 600, speed: 10 }] } }]).state
  assert.deepEqual(ran(goal, last), [['달리기', 10, 10]])
  assert.deepEqual(ran({ ...goal, usedPlanIds: ['lh-g'] }, last)[1], ['달리기', 20, 8.5], '목표를 쓰고 나면 정해 둔 것으로 돌아온다')
})

test('정해 둔 러닝은 오늘 화면에 목표와 같은 모양으로 나온다', () => {
  assert.deepEqual(goalView(preset()), { km: 3.3, minutes: 30, pace: '9:05', note: undefined, rows: [{ name: '걷기', numbers: '3.0km/h, 5분' }, { name: '달리기', numbers: '8.5km/h, 20분' }, { name: '걷기', numbers: '3.0km/h, 5분' }] })
  assert.equal(goalView(seed), undefined)
  assert.equal(goalView({ ...seed, runSections: [] }), undefined)
})

test('구간을 더하고 고치고 옮기고 뺀다', () => {
  let s = addSection(seed, 'a')
  assert.deepEqual(s.runSections, [{ id: 'a', ...WALK }], '처음에는 걷기 3.0km/h 5분')
  s = addSection(s, 'b')
  assert.deepEqual(s.runSections![1], { id: 'b', ...WALK }, '그다음부터는 마지막 구간을 복사한다')
  s = setSection(s, 'b', { name: '달리기' })
  assert.equal(s.runSections![1].speed, 8, '달리기로 바꾸면 달리기의 처음 속도')
  s = setSection(s, 'b', { speed: 8.5, reps: 1200 })
  s = setSection(addSection(s, 'c'), 'c', { name: '걷기' })
  assert.equal(s.runSections![2].speed, 3)
  s = setSection(addSection(s, 'd'), 'd', { name: '달리기' })
  assert.equal(s.runSections![3].speed, 8.5, '이미 정한 달리기의 속도를 따른다')
  assert.deepEqual(moveSection(s, 'd', 0).runSections!.map((x) => x.id), ['d', 'a', 'b', 'c'])
  const gone = removeSection(s, 'b')
  assert.deepEqual(gone.runSections!.map((x) => x.id), ['a', 'c', 'd'])
  assert.deepEqual(restoreSection(gone, s.runSections![1], 1), s)
  assert.equal(removeSection(addSection(seed, 'a'), 'a').runSections, undefined, '모두 빼면 정하지 않은 것이다')
  let many = seed
  for (let i = 0; i < 25; i++) many = addSection(many, `m${i}`)
  assert.equal(many.runSections!.length, 20)
})

test('따로 하는 유산소는 정해 둔 숫자로 시작하고, 지우면 지난번 숫자로 돌아간다', () => {
  const last = [record('cardio', 'incline-walk', 1800, 4)]
  const s = setSolo(seed, 'incline-walk', { weight: null, reps: 3600, incline: 5, speed: 5 })
  const numbers = (state: AppState) => { const { reps, incline, speed } = startCardio(state, last, now, id, '유산소', 'cardio', 'incline-walk')!.exercises[0].sets[0]; return [reps, incline, speed] }
  assert.deepEqual(numbers(s), [3600, 5, 5])
  assert.deepEqual(soloView(s, last, '2026-12-24')!.numbers, { weight: null, reps: 3600, incline: 5, speed: 5 })
  assert.deepEqual(numbers(clearSolo(s, 'incline-walk')), [1800, 2, 4])
  assert.equal(clearSolo(s, 'incline-walk').soloNumbers, undefined)
  // 러닝 날과 근력운동 안의 유산소는 바뀌지 않는다.
  const run = setSolo(seed, 'indoor-run', { weight: null, reps: 600, speed: 6 })
  assert.deepEqual(ran(run, [record('run', 'indoor-run', 1800, 9)]), [[undefined, 30, 9]])
  const inside = { ...s, routines: [{ id: 'r', name: '하체', items: [{ exerciseId: 'incline-walk', sets: 1, reps: 1200, weight: null, rest: 0, incline: 4, speed: 4 }] }] }
  assert.equal(todayExercises(inside, 'r', [], '2026-12-24').list[0].sets[0].reps, 1200)
})

test('루틴 탭의 작은 글', () => {
  assert.equal(runText(preset()), '3.0km/h 5분 → 8.5km/h 20분 → 3.0km/h 5분')
  assert.equal(runText(seed), '지난번 숫자로 시작')
  assert.equal(soloText(seed), '지난번 숫자로 시작')
  const one = setSolo(seed, 'incline-walk', { weight: null, reps: 3600, incline: 5, speed: 5 })
  assert.equal(soloText(one), '인클라인 걷기 5%, 5.0km/h, 60분')
  assert.equal(soloText(setSolo(one, 'cycle', { weight: null, reps: 600 })), '인클라인 걷기, 사이클')
  assert.deepEqual(soloList(one, []).map((x) => [x.exercise.name, x.small]), [
    ['인클라인 걷기', '5%, 5.0km/h, 60분'], ['사이클', '지난번 숫자로 시작'], ['실내 걷기', '지난번 숫자로 시작'], ['실내 달리기', '지난번 숫자로 시작']])
})

test('정해 둔 것은 파일에 남고, 클로드가 읽는 요약에도 들어간다', () => {
  assert.ok(isState(JSON.parse(JSON.stringify(setSolo(preset(), 'cycle', { weight: null, reps: 600 })))))
  assert.ok(isState(seed), '예전 파일에는 없다')
  assert.ok(!isState({ ...seed, runSections: [{ name: '걷기' }] }))
  assert.ok(!isState({ ...seed, soloNumbers: [] }))
  const { run } = hubSummary(preset(), [], '2026-12-24') as { run: { goal?: unknown; usual: { name: string; seconds: number; speed: number }[] } }
  assert.equal(run.goal, undefined)
  assert.deepEqual(run.usual[1], { name: '달리기', seconds: 1200, speed: 8.5 })
  assert.equal('run' in hubSummary(seed, [], '2026-12-24'), false)
})
