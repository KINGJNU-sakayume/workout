import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runStats } from '../src/domain/run.ts'
import type { RecordFile } from '../src/domain/types.ts'

const run = (date: string, speed: number, minutes: number, over: Partial<RecordFile> = {}): RecordFile => ({
  id: `${date} ${speed} ${minutes}`, kind: 'run', date, startedAt: `${date}T10:00:00Z`, endedAt: `${date}T11:00:00Z`, gym: '', memos: [],
  exercises: [{ exerciseId: 'indoor-run', name: '실내 달리기', load: 'cardio', sets: [{ id: '1', weight: null, reps: minutes * 60, speed }] }], ...over,
})
const today = '2026-12-23'

test('지난번 숫자, 이번 달 합계, 최근 일곱 번', () => {
  const days = ['11-20', '11-24', '11-28', '12-02', '12-07', '12-11', '12-15', '12-22'].map((d) => run(`2026-${d}`, 9.4, 32))
  const s = runStats(days, today)!
  assert.deepEqual(s.last, { date: '2026-12-22', km: 5, minutes: 32, pace: '6:24' })
  assert.deepEqual(s.month, { count: 5, km: 25 })
  assert.deepEqual([s.bars.length, s.bars[0].date], [7, '2026-11-24'])
})

test('하루에 둘이면 합치고 1km마다는 다시 계산한다', () => {
  const s = runStats([run(today, 10, 30), run(today, 8, 15)], today)!
  assert.deepEqual([s.last, s.month, s.bars.length], [{ date: today, km: 7, minutes: 45, pace: '6:26' }, { count: 2, km: 7 }, 1])
})

test('숫자가 없는 예전 러닝과 루틴에 넣은 실내 달리기는 세지 않는다', () => {
  assert.equal(runStats([run(today, 9, 30, { exercises: [] }), run(today, 9, 30, { kind: 'routine', routineId: 'r' })], today), undefined)
})
