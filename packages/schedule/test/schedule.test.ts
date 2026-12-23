import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  addSlot, changeDay, complete, deleteRoutine, moveSlot, passRests, planDays, removeSlot,
  type Activity, type DayPlan, type Schedule,
} from '../src/schedule.ts'

// 이름은 여기 데이터에만 있다. 규칙은 id만 안다.
const names: Record<string, string> = {
  r1: '상체', r2: '하체', c: '가슴', b: '등', s: '어깨', l: '하체', a: '팔',
}
const upper: Activity = { kind: 'routine', routineId: 'r1' }
const lower: Activity = { kind: 'routine', routineId: 'r2' }
const run: Activity = { kind: 'run' }
const rest: DayPlan = { kind: 'rest' }

const label = (p: DayPlan) => p.kind === 'routine' ? names[p.routineId] : p.kind === 'run' ? '러닝' : '휴식'
const day = (n: number) => `2026-12-${n}`
const plans = (s: Schedule, from: number, count: number) => planDays(s, day(from), count).map((d) => label(d.plan))

function cycle(activities: DayPlan[], next = 0): Schedule {
  const slots = activities.map((activity, i) => ({ id: `slot${i}`, activity }))
  return { mode: 'cycle', slots, nextSlotId: `slot${next}`, weekly: Array(7).fill(rest), overrides: {}, countedRecordIds: [] }
}
/** 23일에 하체를 마쳤다. 24일 상체, 25일 러닝, 26일 하체 차례다. (그림 23) */
const start = () => cycle([upper, run, lower])
/** 그날 바로 마친 기록. */
const finish = (s: Schedule, id: string, date: number, activity: Activity) =>
  complete(s, { id, date: day(date), activity }, { today: day(date), laterRecordExists: false })
const weekly = (): Schedule => ({ ...start(), mode: 'weekly', weekly: [upper, run, lower, upper, run, lower, rest] })

// DESIGN-ROUTINES.md의 `순서대로` 표

test('차례가 러닝인데 이틀 쉬고 앱을 염: 오늘은 러닝', () => {
  const s = finish(start(), 'x', 24, upper)
  assert.deepEqual(plans(s, 27, 2), ['러닝', '하체'])
})

test('25일 러닝 자리에 휴식을 넣음: 26일 러닝, 27일 하체', () => {
  const s = changeDay(start(), day(24), day(25), rest)
  assert.deepEqual(plans(s, 24, 4), ['상체', '휴식', '러닝', '하체'])
})

test('25일과 26일에 휴식을 넣음: 27일 러닝', () => {
  const s = changeDay(changeDay(start(), day(24), day(25), rest), day(24), day(26), rest)
  assert.deepEqual(plans(s, 24, 4), ['상체', '휴식', '휴식', '러닝'])
})

test('25일의 휴식을 다시 러닝으로 바꿈: 26일 하체, 처음 상태로 돌아감', () => {
  const s = changeDay(changeDay(start(), day(24), day(25), rest), day(24), day(25), run)
  assert.deepEqual(plans(s, 24, 3), ['상체', '러닝', '하체'])
  assert.deepEqual(s, start())
})

test('차례가 하체인데 상체를 하고 마침: 다음은 러닝', () => {
  const s = finish(cycle([upper, run, lower], 2), 'x', 26, upper)
  assert.deepEqual(plans(s, 27, 2), ['러닝', '하체'])
})

// 달력

test('달력은 그림 23처럼 이어진다', () => {
  assert.deepEqual(planDays(start(), day(30), 3).map((d) => d.date), ['2026-12-30', '2026-12-31', '2027-01-01'])
  assert.deepEqual(plans(start(), 24, 7), ['상체', '러닝', '하체', '상체', '러닝', '하체', '상체'])
})

test('휴식을 넣으면 뒤가 그림 37처럼 밀린다', () => {
  const s = changeDay(start(), day(24), day(25), rest)
  assert.deepEqual(plans(s, 24, 7), ['상체', '휴식', '러닝', '하체', '상체', '러닝', '하체'])
})

test('앞날을 차례가 아닌 것으로 바꾸면 거기서부터 이어진다', () => {
  const s = changeDay(start(), day(24), day(24), lower)
  assert.deepEqual(plans(s, 24, 3), ['하체', '상체', '러닝'])
})

test('지나간 휴식은 다음 차례에 영향을 주지 않는다', () => {
  const s = changeDay(start(), day(24), day(24), rest)
  assert.deepEqual(plans(s, 25, 2), ['상체', '러닝'])
})

test('같은 날을 두 번 바꾸면 나중 것이 이긴다', () => {
  const s = changeDay(changeDay(start(), day(24), day(25), rest), day(24), day(25), lower)
  assert.deepEqual(plans(s, 24, 3), ['상체', '하체', '상체'])
})

test('지난날은 바꿀 수 없다', () => {
  assert.throws(() => changeDay(start(), day(24), day(23), rest), RangeError)
})

// 마치기

test('같은 것이 두 번 있어도 자리를 따라간다', () => {
  let s = cycle([upper, run, lower, run])
  assert.deepEqual(plans(s, 24, 5), ['상체', '러닝', '하체', '러닝', '상체'])
  s = finish(s, 'a', 24, upper)
  s = finish(s, 'b', 25, run)
  assert.equal(s.nextSlotId, 'slot2')
  s = finish(s, 'c', 26, lower)
  s = finish(s, 'd', 27, run)
  assert.equal(s.nextSlotId, 'slot0')
})

test('같은 기록은 한 번만 센다', () => {
  // 차례가 한 바퀴 돌아 다시 상체가 되어도 옛 기록이 또 움직이면 안 된다.
  const once = finish(start(), 'x', 24, upper)
  assert.equal(once.nextSlotId, 'slot1')
  assert.deepEqual(finish(once, 'x', 24, upper), once)
})

test('하루에 둘을 하면 둘 다 차례를 움직인다', () => {
  const s = finish(finish(start(), 'x', 24, upper), 'y', 24, run)
  assert.deepEqual(plans(s, 25, 1), ['하체'])
})

test('순서에 없는 루틴을 마치면 자리를 움직이지 않는다', () => {
  const s = finish(start(), 'x', 24, { kind: 'routine', routineId: 'c' })
  assert.deepEqual(plans(s, 25, 2), ['상체', '러닝'])
})

const lateRun = (s: Schedule, laterRecordExists: boolean) =>
  complete(s, { id: 'late', date: day(25), activity: run }, { today: day(27), laterRecordExists })

test('늦게 들어온 러닝은 뒤 기록이 없고 차례가 러닝이었으면 움직인다', () => {
  assert.equal(lateRun(cycle([upper, run, lower], 1), false).nextSlotId, 'slot2')
})

test('늦게 들어온 러닝은 뒤에 다른 기록이 있으면 움직이지 않는다', () => {
  assert.equal(lateRun(cycle([upper, run, lower], 1), true).nextSlotId, 'slot1')
})

test('늦게 들어온 러닝은 차례가 러닝이 아니었으면 움직이지 않는다', () => {
  const s = lateRun(cycle([upper, run, lower], 2), false)
  assert.equal(s.nextSlotId, 'slot2')
  // 나중에 차례가 러닝이 된 뒤 같은 기록이 다시 들어와도 그대로다.
  assert.equal(lateRun({ ...s, nextSlotId: 'slot1' }, false).nextSlotId, 'slot1')
})

test('자정을 넘겨 마친 근력운동은 차례를 움직인다', () => {
  const s = complete(start(), { id: 'x', date: day(24), activity: upper }, { today: day(25), laterRecordExists: false })
  assert.equal(s.nextSlotId, 'slot1')
})

// 순서 고치기

test('차례인 자리를 빼면 그다음 자리가 차례가 된다', () => {
  assert.deepEqual(plans(removeSlot(cycle([upper, run, lower], 1), 'slot1'), 24, 2), ['하체', '상체'])
  assert.deepEqual(plans(removeSlot(cycle([upper, run, lower], 2), 'slot2'), 24, 2), ['상체', '러닝'])
})

test('차례가 아닌 자리를 빼면 차례는 그대로다', () => {
  assert.deepEqual(plans(removeSlot(cycle([upper, run, lower], 1), 'slot0'), 24, 3), ['러닝', '하체', '러닝'])
})

test('마지막 하나는 뺄 수 없다', () => {
  assert.deepEqual(plans(removeSlot(cycle([upper]), 'slot0'), 24, 1), ['상체'])
})

test('순서를 옮겨도 차례는 같은 것에 남는다', () => {
  const s = moveSlot(cycle([upper, run, lower], 1), 'slot1', 2)
  assert.deepEqual(plans(s, 24, 3), ['러닝', '상체', '하체'])
  assert.deepEqual(plans(moveSlot(start(), 'slot2', 0), 24, 3), ['상체', '러닝', '하체'])
})

test('새 자리는 맨 끝에 들어가고 차례는 그대로다', () => {
  const s = addSlot(start(), { id: 'new', activity: { kind: 'routine', routineId: 's' } })
  assert.deepEqual(plans(s, 24, 5), ['상체', '러닝', '하체', '어깨', '상체'])
})

test('순서가 상체, 러닝, 하체일 때 러닝을 추가: 상체, 러닝, 하체, 러닝이고 다음 차례는 그대로', () => {
  const before = cycle([upper, run, lower], 1)
  const after = addSlot(before, { id: 'new', activity: run })
  assert.deepEqual(after.slots.map((s) => s.activity), [upper, run, lower, run])
  assert.equal(after.nextSlotId, before.nextSlotId)
})

// 루틴 삭제

test('루틴을 삭제하면 순서에서 빠지고 요일 자리는 휴식이 된다', () => {
  const s = deleteRoutine(weekly(), 'r1')
  // 28일은 월요일이다.
  assert.deepEqual(plans(s, 28, 4), ['휴식', '러닝', '하체', '휴식'])
  assert.deepEqual(plans({ ...s, mode: 'cycle' }, 24, 3), ['러닝', '하체', '러닝'])
})

test('삭제한 루틴으로 바꿔 둔 날은 원래 차례로 돌아간다', () => {
  const s = changeDay(start(), day(24), day(25), lower)
  assert.deepEqual(plans(deleteRoutine(s, 'r2'), 24, 3), ['상체', '러닝', '상체'])
})

test('순서가 비면 휴식이고, 새로 넣은 것이 차례가 된다', () => {
  const empty = deleteRoutine(cycle([upper]), 'r1')
  assert.deepEqual(plans(empty, 24, 2), ['휴식', '휴식'])
  assert.deepEqual(plans(addSlot(empty, { id: 'new', activity: lower }), 24, 1), ['하체'])
})

// 요일마다

test('요일마다는 못 한 날을 미루지 않는다', () => {
  assert.deepEqual(plans(weekly(), 24, 5), ['상체', '러닝', '하체', '휴식', '상체'])
  assert.deepEqual(plans(weekly(), 25, 1), ['러닝'])
})

test('요일마다에서 하루를 바꾸면 그날만 바뀌고, 되돌리면 처음과 같다', () => {
  const s = changeDay(weekly(), day(24), day(25), rest)
  assert.deepEqual(plans(s, 24, 4), ['상체', '휴식', '하체', '휴식'])
  assert.deepEqual(changeDay(s, day(24), day(25), run), weekly())
})

test('요일마다를 쓰는 동안 마친 것은 순서대로의 차례를 움직이지 않는다', () => {
  assert.equal(finish(weekly(), 'x', 24, upper).nextSlotId, 'slot0')
})

// 2분할에서 5분할로

test('다섯 루틴도 데이터만 바꿔 한 바퀴 돈다', () => {
  let s = start()
  for (const id of ['c', 'b', 's', 'l', 'a']) s = addSlot(s, { id, activity: { kind: 'routine', routineId: id } })
  s = deleteRoutine(deleteRoutine(s, 'r1'), 'r2')
  s = moveSlot(s, 'slot1', 5)
  assert.deepEqual(plans({ ...s, nextSlotId: 'c' }, 24, 7), ['가슴', '등', '어깨', '하체', '팔', '러닝', '가슴'])
})

// 순서에 넣은 휴식. 하루가 지나면 마친 것으로 보고 다음 자리로 간다.

const withRest = () => cycle([upper, rest, lower])

test('순서의 휴식은 앞의 것을 마친 다음 날이고, 그다음 날은 이어서 한다', () => {
  assert.deepEqual(plans(withRest(), 24, 5), ['상체', '휴식', '하체', '상체', '휴식'])
  const s = finish(withRest(), 'x', 24, upper)
  assert.deepEqual(plans(s, 25, 3), ['휴식', '하체', '상체'])
  assert.deepEqual(plans(s, 26, 2), ['하체', '상체'])
})

test('며칠 뒤에 열어도 휴식은 하루만 지난 것으로 보고, 못 한 운동은 남는다', () => {
  assert.deepEqual(plans(finish(withRest(), 'x', 20, upper), 27, 2), ['하체', '상체'])
})

test('휴식을 두 번 이어 넣으면 이틀 쉰다', () => {
  const s = finish(cycle([upper, rest, rest, lower]), 'x', 24, upper)
  assert.deepEqual(plans(s, 25, 3), ['휴식', '휴식', '하체'])
  assert.deepEqual(plans(s, 26, 2), ['휴식', '하체'])
  assert.deepEqual(plans(s, 27, 1), ['하체'])
})

test('쉬는 차례에 운동하면 거기서부터 이어간다', () => {
  const s = finish(finish(withRest(), 'x', 24, upper), 'y', 25, lower)
  assert.deepEqual(plans(s, 26, 3), ['상체', '휴식', '하체'])
})

test('쉬는 차례에 순서에 없는 것을 해도 하루가 지나면 다음으로 간다', () => {
  const other: Activity = { kind: 'routine', routineId: 'c' }
  const s = finish(finish(cycle([upper, rest, rest, lower]), 'x', 24, upper), 'y', 26, other)
  assert.deepEqual(plans(s, 27, 2), ['하체', '상체'])
})

test('날짜에 끼운 휴식은 순서의 휴식을 쓰지 않는다', () => {
  const s = changeDay(withRest(), day(24), day(24), rest)
  assert.deepEqual(plans(s, 24, 4), ['휴식', '상체', '휴식', '하체'])
})

test('쉬는 차례의 날을 운동으로 바꾸면 휴식을 건너뛴다', () => {
  const s = changeDay(withRest(), day(24), day(25), lower)
  assert.deepEqual(plans(s, 24, 4), ['상체', '하체', '상체', '휴식'])
})

test('뒤늦게 들어온 러닝은 휴식이 지난 뒤의 차례였어도 센다', () => {
  const s = finish(cycle([upper, rest, run, lower]), 'x', 22, upper)
  const late = complete(s, { id: 'y', date: day(24), activity: run }, { today: day(26), laterRecordExists: false })
  assert.deepEqual(plans(late, 26, 2), ['하체', '상체'])
})

test('지나간 휴식을 옮겨도 차례는 남은 것에 있다', () => {
  const s = passRests(finish(withRest(), 'x', 24, upper), day(26))
  assert.deepEqual(plans(moveSlot(s, 'slot1', 2), 26, 3), ['하체', '휴식', '상체'])
})

test('휴식만 남아도 멈추지 않는다', () => {
  assert.deepEqual(plans(cycle([rest]), 24, 2), ['휴식', '휴식'])
})
