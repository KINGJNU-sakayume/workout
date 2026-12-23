import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Activity, DayPlan } from '../../../packages/schedule/src/schedule.ts'
import { choices, planName, restView, runView, todayView } from '../src/domain/today.ts'
import type { AppState, RecordFile } from '../src/domain/types.ts'

const r = (routineId: string): Activity => ({ kind: 'routine', routineId })
const run: Activity = { kind: 'run' }
const rest: DayPlan = { kind: 'rest' }
const today = '2026-12-23' // 수요일
const state = (activities: Activity[], next: number, over: Partial<AppState['schedule']> = {}): AppState => ({
  exercises: [], plans: [], usedPlanIds: [], gym: '',
  routines: ['상체', '하체', '어깨'].map((name, i) => ({ id: `r${i}`, name, items: [] })),
  schedule: { mode: 'cycle', slots: activities.map((activity, i) => ({ id: `s${i}`, activity })), nextSlotId: `s${next}`,
    weekly: [r('r0'), run, r('r1'), r('r0'), run, r('r1'), rest], overrides: {}, countedRecordIds: [], ...over },
})
const abc = [r('r0'), run, r('r1')]
const record = (date: string, activity: Activity, name = '그때 이름'): RecordFile => ({
  id: `${date}-${name}`, date, startedAt: `${date}T10:00:00Z`, endedAt: `${date}T11:00:00Z`, gym: '', memos: [],
  exercises: [{ exerciseId: 'e', name: '운동', load: 'weight', sets: [{ id: 's', weight: 10, reps: 10 }] }],
  ...(activity.kind === 'routine' ? { kind: 'routine', routineId: activity.routineId, routineName: name } : { kind: 'run' }),
})
const names = (s: AppState, plans: DayPlan[]) => plans.map((p) => planName(s, p))

test('오늘 할 것은 차례이고, 마치면 한 것을 그때의 이름으로 보여준다', () => {
  const s = state(abc, 2)
  assert.deepEqual(todayView(s, [], today), { plan: r('r1'), name: '하체', done: undefined })
  const done = record(today, r('r1'))
  assert.deepEqual(todayView(state(abc, 0), [record('2026-12-22', run), done], today), { plan: r('r1'), name: '그때 이름', done })
})

test('하나를 마친 날에 다른 것을 고르면 그것을 할 수 있다', () => {
  const s = state(abc, 0, { overrides: { [today]: run } })
  assert.deepEqual(todayView(s, [record(today, r('r1'))], today).done, undefined)
  assert.deepEqual(todayView(s, [record(today, r('r1'))], today).plan, run)
  const both = [record(today, r('r1')), { ...record(today, run), startedAt: `${today}T12:00:00Z` }]
  assert.equal(todayView(s, both, today).done?.kind, 'run')
})

test('고를 것은 지금 것 다음 차례부터, 순서에 없는 루틴, 휴식 순서다', () => {
  const s = state(abc, 2)
  assert.deepEqual(names(s, choices(s, [], today)), ['상체', '러닝', '어깨', '휴식'])
  const twice = state([r('r0'), run, r('r1'), run], 1)
  assert.deepEqual(names(twice, choices(twice, [], today)), ['하체', '상체', '어깨', '휴식'])
})

test('쉬는 날에는 차례의 것을 모두 고를 수 있고 휴식은 없다', () => {
  const s = state(abc, 1, { overrides: { [today]: rest } })
  assert.deepEqual(names(s, choices(s, [], today)), ['러닝', '하체', '상체', '어깨'])
})

test('마친 뒤에도 휴식을 고를 수 있고, 한 것을 다시 고르면 돌아온다', () => {
  const s = state(abc, 1)
  const did = [record(today, r('r0'))]
  assert.deepEqual(names(s, choices(s, did, today)), ['러닝', '하체', '어깨', '휴식'])
  const resting = state(abc, 1, { overrides: { [today]: rest } })
  assert.deepEqual(todayView(resting, did, today), { plan: rest, name: '휴식', done: undefined })
  assert.deepEqual(names(resting, choices(resting, did, today)), ['러닝', '하체', '상체', '어깨'])
  assert.equal(restView(resting, did, today).next?.title, '내일은 러닝')
  const back = state(abc, 1, { overrides: { [today]: r('r0') } })
  assert.equal(todayView(back, did, today).done, did[0])
})

test('둘을 마친 날에는 고른 쪽의 기록을 보여준다', () => {
  const did = [
    { ...record(today, r('r0')), startedAt: '2026-12-23T09:00:00.000Z' },
    { ...record(today, r('r1')), startedAt: '2026-12-23T10:00:00.000Z' },
  ]
  assert.equal(todayView(state(abc, 1), did, today).done, did[1])
  const first = state(abc, 1, { overrides: { [today]: r('r0') } })
  assert.equal(todayView(first, did, today).done, did[0])
  assert.deepEqual(names(first, choices(first, did, today)), ['러닝', '하체', '어깨', '휴식'])
})

test('요일마다는 내일 요일부터 보여준다', () => {
  const s = state(abc, 0, { mode: 'weekly' })
  assert.deepEqual(names(s, choices(s, [], today)), ['상체', '러닝', '어깨', '휴식'])
})

test('쉬는 날에는 마지막으로 한 지 며칠 됐는지와 다음에 할 것을 보여준다', () => {
  const s = state(abc, 2, { overrides: { [today]: rest } })
  const records = [record('2026-12-19', r('r0')), record('2026-12-10', r('r0')), record(today, run)]
  assert.deepEqual(restView(s, records.slice(0, 2), today), {
    last: [{ name: '상체', days: 4 }, { name: '러닝', days: null }, { name: '하체', days: null }],
    next: { title: '내일은 하체', plan: r('r1') },
  })
  const more = { ...s, schedule: { ...s.schedule, overrides: { [today]: rest, '2026-12-24': rest } } }
  assert.equal(restView(more, [], today).next?.title, '금요일은 하체')
  assert.equal(restView(s, records, today).last[1].days, 0)
})

test('세트 없이 메모만 남긴 날은 마친 날이 아니다', () => {
  const memoOnly = { ...record(today, r('r1')), exercises: [] }
  assert.equal(todayView(state(abc, 1), [memoOnly], today).done, undefined)
  const s = { ...state(abc, 1) }
  assert.equal(restView(s, [memoOnly], today).last.every((l) => l.days === null), true)
})

test('러닝 날에는 며칠 전 표시와 러닝 다음에 할 것을 보여준다', () => {
  const before = [record('2026-12-19', r('r0')), record('2026-12-22', run)]
  const asked = runView(state(abc, 1), before, today)
  assert.deepEqual(asked.last, [{ name: '상체', days: 4 }, { name: '러닝', days: 1 }, { name: '하체', days: null }])
  assert.deepEqual(asked.next, { title: '다음은 하체', plan: r('r1') })
  // 마치면 차례가 하체로 넘어가 있다.
  const done = runView(state(abc, 2), [...before, record(today, run)], today)
  assert.deepEqual(done.last.map((l) => l.days), [4, 0, null])
  assert.deepEqual(done.next, asked.next)
})

test('러닝 다음 날이 휴식이면 그다음에 할 것을 쓰고, 다음도 러닝일 수 있다', () => {
  const s = state(abc, 1, { overrides: { '2026-12-24': rest } })
  assert.equal(runView(s, [], today).next!.title, '다음은 하체')
  assert.deepEqual(runView(state([run], 0), [], today).next, { title: '다음은 러닝', plan: run })
})
