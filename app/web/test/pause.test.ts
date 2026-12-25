// 유산소를 멈추는 것과, 도중에 속도를 바꾼 것
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { kilometers, partsOf, withCardio } from '../src/domain/cardio.ts'
import { historyRows, historyStats } from '../src/domain/history.ts'
import { hubSummary } from '../src/domain/hubSummary.ts'
import { lastSets } from '../src/domain/numbers.ts'
import { shareRows } from '../src/domain/summary.ts'
import type { AppState } from '../src/domain/types.ts'
import { applyWatch } from '../src/domain/watch.ts'
import {
  changeGoing, changeTimer, finish, finishTimer, pauseTimer, READY, resumeTimer, setNumbers, settleTimer, startCardio, startTimer, uncheckSet, type Active,
} from '../src/domain/workout.ts'

const seed = withCardio(JSON.parse(readFileSync(new URL('../src/seed.json', import.meta.url), 'utf8')) as AppState)
const MIN = 60_000
const from = Date.parse('2026-12-24T10:00:00Z')
let n = 0
const only = (a: Active) => a.exercises[0].sets[0]
/** `from`부터 흐르는 유산소. */
function going(minutes = 30, id = 'indoor-run', speed = 8): Active {
  let a = startCardio(seed, [], new Date(from - READY), () => `p${n++}`, '유산소', 'cardio', id)!
  a = setNumbers(a, only(a).id, { weight: null, reps: minutes * 60, incline: 6, speed })
  return startTimer(a, only(a).id, from - READY)
}
const at = (minutes: number) => from + minutes * MIN
const speed = (a: Active, value: number, minutes: number) => changeGoing(a, only(a).id, { ...only(a), speed: value }, at(minutes))

test('멈춘 동안에는 남은 시간이 그대로고, 계속하면 멈춘 만큼 늦게 끝난다', () => {
  const paused = pauseTimer(going(), at(10))
  assert.equal(paused.timer!.pausedAt, at(10))
  // 앱이 꺼졌다가 한참 뒤에 다시 열려도 멈춘 채로 있다.
  assert.equal(settleTimer(paused, at(500)), paused)
  assert.equal(pauseTimer(paused, at(11)), paused)
  const again = resumeTimer(paused, at(20))
  assert.deepEqual(again.timer, { setId: only(paused).id, startedAt: at(10), endsAt: at(40) })
  assert.equal(resumeTimer(again, at(21)), again)
  assert.equal(only(settleTimer(again, at(40))).reps, 1800)
})

test('멈춘 채로 마치면 한 시간만큼 남고, 저절로 끝난 것이 아니다', () => {
  const done = finishTimer(pauseTimer(going(), at(12)), at(50))
  assert.deepEqual([only(done).done, only(done).reps, only(done).doneAt, done.overAt, done.timer], [true, 720, at(12), undefined, undefined])
  assert.equal(finish(pauseTimer(going(), at(12)), new Date(at(20)))!.exercises[0].sets[0].reps, 720)
})

test('3초를 세는 동안과 버티는 운동은 멈추지 않는다', () => {
  const ready = going()
  assert.equal(pauseTimer(ready, from - 1000), ready)
  const hold: Active = { ...ready, exercises: [{ ...ready.exercises[0], exercise: { ...ready.exercises[0].exercise, load: 'time' } }] }
  assert.equal(pauseTimer(hold, at(1)), hold)
  assert.equal(pauseTimer(ready, at(30)), ready)
})

test('멈춘 동안 시간을 바꿔도 멈춘 채로 있다', () => {
  const paused = pauseTimer(going(), at(10))
  assert.deepEqual(changeTimer(paused, 60, at(400)).timer, { ...paused.timer, endsAt: at(31) })
  assert.equal(changeTimer(paused, -60, at(400)).timer!.endsAt, at(29))
})

test('워치에서 멈추고 계속해도 같고, 늦게 와도 누른 시각을 따른다', () => {
  const a = going()
  const setId = only(a).id
  const paused = applyWatch(a, { id: 'e1', type: 'pause', at: at(10), setId })
  assert.deepEqual(paused.timer, pauseTimer(a, at(10)).timer)
  assert.deepEqual(applyWatch(paused, { id: 'e2', type: 'resume', at: at(15), setId }).timer, resumeTimer(pauseTimer(a, at(10)), at(15)).timer)
  assert.equal(applyWatch(a, { id: 'e3', type: 'pause', at: at(10), setId: 'gone' }).timer, a.timer)
})

test('30분 중 10분 뒤에 8.0에서 9.0km/h로 바꾸면 4.3km다', () => {
  const a = speed(going(), 9, 10)
  assert.deepEqual([only(a).speed, only(a).legs], [9, [{ seconds: 600, speed: 8 }]])
  const record = finish(settleTimer(a, at(30)), new Date(at(30)))!
  const [set] = record.exercises[0].sets
  assert.equal(kilometers(set)!.toFixed(1), '4.3')
  assert.equal(historyStats(record), '4.3km, 30분')
  assert.equal(historyRows(record)[0].numbers, '8.0km/h, 10분\n9.0km/h, 20분')
  assert.deepEqual(shareRows(record)[0].lines, [{ main: '10분', side: '8.0km/h' }, { main: '20분', side: '9.0km/h' }])
  // 다음에는 마지막 속도로 시작하고, 나눈 것은 따라오지 않는다.
  assert.deepEqual(lastSets([record], 'indoor-run', 'cardio')!.map((s) => [s.speed, s.reps]), [[9, 1800]])
  const next = startCardio(seed, [record], new Date(at(60)), () => `p${n++}`, '유산소', 'cardio', 'indoor-run')!
  assert.deepEqual([only(next).speed, only(next).legs], [9, undefined])
  // 클로드가 읽는 요약에는 나누어 넣는다.
  assert.deepEqual(hubSummary(seed, [record], '2026-12-24').records[0].exercises[0].sets, [{ weight: null, reps: 600, speed: 8 }, { weight: null, reps: 1200, speed: 9 }])
})

test('이어 누르는 동안은 하나로 보고, 되돌리면 나누지 않는다', () => {
  let a = going()
  for (let i = 1; i <= 5; i++) a = changeGoing(a, only(a).id, { ...only(a), speed: 8 + i / 10 }, at(10) + i * 1000)
  assert.deepEqual([only(a).speed, only(a).legs], [8.5, [{ seconds: 601, speed: 8 }]])
  assert.equal(only(changeGoing(a, only(a).id, { ...only(a), speed: 8 }, at(10) + 7000)).legs, undefined)
  // 시작하자마자 바꾼 것도 나누지 않는다.
  assert.equal(only(speed(going(), 9, 0.1)).legs, undefined)
  // 시작하기 전에 바꾼 것은 나누지 않는다.
  assert.equal(only(changeGoing(going(), only(going()).id, { ...only(going()), speed: 9 }, from - 1000)).legs, undefined)
})

test('멈춘 동안은 나누는 시간에 들어가지 않는다', () => {
  let a = resumeTimer(pauseTimer(going(), at(10)), at(25))
  a = speed(a, 9, 30)
  assert.deepEqual(only(a).legs, [{ seconds: 900, speed: 8 }])
  assert.deepEqual(only(speed(pauseTimer(going(), at(10)), 9, 100)).legs, [{ seconds: 600, speed: 8 }])
})

test('경사만 바꿔도 나누고, 나눈 분을 더하면 전체와 같다', () => {
  let a = going(60, 'incline-walk', 4.5)
  a = changeGoing(a, only(a).id, { ...only(a), incline: 8 }, at(20.5))
  a = speed(a, 5, 40.5)
  const record = finish(settleTimer(a, at(60)), new Date(at(60)))!
  assert.equal(historyRows(record)[0].numbers, '6%, 4.5km/h, 21분\n8%, 4.5km/h, 20분\n8%, 5.0km/h, 19분')
})

test('일찍 마쳐 반올림으로 짧아져도 거리가 줄거나 음수가 되지 않는다', () => {
  const a = finishTimer(speed(going(), 9, 10.2), at(10.4))
  assert.equal(only(a).reps, 600)
  assert.deepEqual(partsOf(only(a)).map((p) => p.reps), [600])
  assert.equal(kilometers(only(a))!.toFixed(2), '1.33')
})

test('체크를 풀고 다시 하면 처음부터 다시 나눈다. 나눈 적 없는 예전 기록은 그대로다', () => {
  const a = settleTimer(speed(going(), 9, 10), at(30))
  assert.equal(only(uncheckSet(a, only(a).id)).legs, undefined)
  assert.equal(kilometers({ weight: null, reps: 1800, speed: 8 }), 4)
})

test('줄이다가 저절로 끝나지 않는다. 남은 시간보다 많이 줄이면 그대로다', () => {
  const a = going(1)
  assert.equal(changeTimer(a, -60, at(0.7)), a)
  const three = going(3)
  assert.equal(changeTimer(three, -60, at(0.7)).timer!.endsAt, at(2))
  assert.equal(changeTimer(three, -60, at(2)), three)
})

test('하는 중에 시간을 바꾸면 시작한 때부터 세어 끝나는 시각이 바뀐다', () => {
  const minutes = (a: Active, reps: number, now: number) => changeGoing(a, only(a).id, { ...only(a), reps: reps * 60 }, now)
  const longer = minutes(going(30), 45, at(10))
  assert.deepEqual([longer.timer!.startedAt, longer.timer!.endsAt, only(longer).reps, only(longer).legs], [from, at(45), 2700, undefined])
  assert.equal(minutes(going(30), 20, at(10)).timer!.endsAt, at(20))
  // 이미 한 시간보다 짧게 쓰면 끝내지 않고, 한 시간 다음의 분으로 맞춘다.
  const short = minutes(going(30), 5, at(10.5))
  assert.deepEqual([short.timer!.endsAt, only(short).reps], [at(11), 660])
  assert.equal(minutes(going(30), 10, at(10)).timer!.endsAt, at(11))
  // 멈춰 있으면 멈춘 채로 바뀐다.
  const paused = minutes(pauseTimer(going(30), at(10)), 12, at(300))
  assert.deepEqual([paused.timer!.pausedAt, paused.timer!.endsAt], [at(10), at(12)])
  // 속도와 함께 바꿔도 둘 다 남는다.
  const a = going(30)
  const mixed = changeGoing(a, only(a).id, { ...only(a), speed: 9, reps: 2400 }, at(10))
  assert.deepEqual([mixed.timer!.endsAt, only(mixed).legs], [at(40), [{ seconds: 600, speed: 8 }]])
})
