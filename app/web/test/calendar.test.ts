import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Activity, DayPlan } from '../../../packages/schedule/src/schedule.ts'
import { dayChoices, monthDays, shiftMonth, type Day } from '../src/domain/calendar.ts'
import { planName } from '../src/domain/today.ts'
import type { AppState, RecordFile } from '../src/domain/types.ts'

const r = (routineId: string): Activity => ({ kind: 'routine', routineId })
const run: Activity = { kind: 'run' }
const rest: DayPlan = { kind: 'rest' }
const today = '2026-12-23'
const state = (over: Partial<AppState['schedule']> = {}): AppState => ({
  exercises: [], plans: [], usedPlanIds: [], gym: '',
  routines: ['상체', '하체', '어깨'].map((name, i) => ({ id: `r${i}`, name, items: [] })),
  schedule: { mode: 'cycle', slots: [r('r0'), run, r('r1')].map((activity, i) => ({ id: `s${i}`, activity })), nextSlotId: 's2',
    weekly: [r('r0'), run, r('r1'), r('r0'), run, r('r1'), rest], overrides: {}, countedRecordIds: [], ...over },
})
const record = (date: string, activity: Activity, name = '그때', over: Partial<RecordFile> = {}): RecordFile => ({
  id: `${date}-${name}`, date, startedAt: `${date}T10:00:00Z`, endedAt: `${date}T11:00:00Z`, gym: '', memos: [],
  exercises: [{ exerciseId: 'e', name: '운동', load: 'weight', sets: [{ id: 's', weight: 10, reps: 10 }] }],
  ...(activity.kind === 'routine' ? { kind: 'routine', routineId: activity.routineId, routineName: name } : { kind: 'run', exercises: [] }), ...over,
})
const memo = { id: 'm', exerciseId: 'e', name: '운동', afterSet: 0, weight: null, reps: null, text: '메모' }
const day = (weeks: (Day | null)[][], date: string) => weeks.flat().find((d) => d?.date === date)!

test('달은 일요일부터 나누고 다른 달의 칸은 비운다', () => {
  const weeks = monthDays(state(), [], today, '2026-12')
  assert.equal(weeks.length, 5)
  assert.deepEqual(weeks.map((w) => w.length), [7, 7, 7, 7, 7])
  assert.deepEqual(weeks[0].map((d) => d?.date.slice(8)), [undefined, undefined, '01', '02', '03', '04', '05'])
  assert.deepEqual(weeks[4].map((d) => d?.date.slice(8)), ['27', '28', '29', '30', '31', undefined, undefined])
  assert.equal(monthDays(state(), [], today, '2026-08').length, 6)
})

test('앞뒤 달로 해를 넘긴다', () => {
  assert.equal(shiftMonth('2026-12', 1), '2027-01')
  assert.equal(shiftMonth('2027-01', -1), '2026-12')
})

test('지난날은 한 것만, 앞날은 7일 뒤까지만 채운다', () => {
  const weeks = monthDays(state(), [record('2026-12-19', r('r0'), '옛이름')], today, '2026-12')
  assert.deepEqual(day(weeks, '2026-12-19'), { date: '2026-12-19', when: 'past', done: ['옛이름'], opens: 'records' })
  assert.deepEqual(day(weeks, '2026-12-20'), { date: '2026-12-20', when: 'past', done: [], rest: true })
  assert.deepEqual(day(weeks, today), { date: today, when: 'today', done: [], plan: r('r1'), opens: 'choices' })
  assert.deepEqual(day(weeks, '2026-12-30').plan, r('r0'))
  assert.deepEqual(day(weeks, '2026-12-31'), { date: '2026-12-31', when: 'ahead', done: [] })
  assert.deepEqual(day(monthDays(state(), [], '2026-12-29', '2027-01'), '2027-01-05').plan, r('r0'))
})

test('휴식을 넣으면 뒤의 날짜가 밀린다', () => {
  const weeks = monthDays(state({ overrides: { '2026-12-25': rest } }), [], today, '2026-12')
  const names = ['23', '24', '25', '26', '27'].map((d) => planName(state(), day(weeks, `2026-12-${d}`).plan!))
  assert.deepEqual(names, ['하체', '상체', '휴식', '러닝', '하체'])
})

test('오늘 마쳤으면 한 것을 보여주고 지난날처럼 연다. 내일부터 차례가 이어진다', () => {
  const weeks = monthDays(state({ nextSlotId: 's0' }), [record(today, r('r1'), '하체')], today, '2026-12')
  assert.deepEqual(day(weeks, today), { date: today, when: 'today', done: ['하체'], opens: 'records' })
  assert.deepEqual(day(weeks, '2026-12-24').plan, r('r0'))
  const resting = monthDays(state({ nextSlotId: 's0', overrides: { [today]: rest } }), [record(today, r('r1'), '하체')], today, '2026-12')
  assert.deepEqual(day(resting, today), day(weeks, today))
  assert.deepEqual(day(resting, '2026-12-24').plan, r('r0'))
})

test('하나를 마치고 오늘 더 할 것을 골랐으면 두 줄이고, 고르는 줄을 연다', () => {
  const weeks = monthDays(state({ nextSlotId: 's0', overrides: { [today]: run } }), [record(today, r('r1'), '하체')], today, '2026-12')
  assert.deepEqual(day(weeks, today), { date: today, when: 'today', done: ['하체'], plan: run, opens: 'choices' })
})

test('하루에 둘을 했으면 한 순서대로 두 줄이다', () => {
  const late = record('2026-12-19', run, '', { startedAt: '2026-12-19T20:00:00Z' })
  assert.deepEqual(day(monthDays(state(), [late, record('2026-12-19', r('r0'), '상체')], today, '2026-12'), '2026-12-19').done, ['상체', '러닝'])
})

test('숫자가 없는 러닝만 한 날은 열 것이 없다', () => {
  assert.equal(day(monthDays(state(), [record('2026-12-22', run)], today, '2026-12'), '2026-12-22').opens, undefined)
})

test('메모만 남긴 날은 한 날로 치지 않지만 메모는 볼 수 있다', () => {
  const only = record('2026-12-19', r('r0'), '상체', { exercises: [], memos: [memo] })
  assert.deepEqual(day(monthDays(state(), [only], today, '2026-12'), '2026-12-19'), { date: '2026-12-19', when: 'past', done: [], rest: true, opens: 'records' })
})

test('고를 수 있는 것은 순서대로, 순서에 없는 루틴, 휴식이다', () => {
  assert.deepEqual(dayChoices(state()).map((p) => planName(state(), p)), ['상체', '러닝', '하체', '어깨', '휴식'])
  assert.deepEqual(dayChoices(state({ slots: [], nextSlotId: null })).map((p) => planName(state(), p)), ['상체', '하체', '어깨', '러닝', '휴식'])
})

test('12월 1일부터 어제까지 한 것이 없는 날만 휴식으로 보여준다', () => {
  const rested = (month: string) => monthDays(state(), [record('2026-12-02', r('r0'))], '2026-12-04', month).flat().filter((d) => d?.rest).map((d) => d!.date)
  assert.deepEqual(rested('2026-11'), [])
  assert.deepEqual(rested('2026-12'), ['2026-12-01', '2026-12-03'])
})
