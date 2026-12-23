import assert from 'node:assert/strict'
import { test } from 'node:test'
import { historyRows, historyStats, historyTitle, recordsOn } from '../src/domain/history.ts'
import type { Memo, RecordFile } from '../src/domain/types.ts'

const memo = (exerciseId: string, text: string): Memo => ({ id: text, exerciseId, name: `${exerciseId} 이름`, afterSet: 1, weight: null, reps: null, text })
const record: RecordFile = {
  id: 'x', kind: 'routine', routineId: 'r', routineName: '하체', date: '2026-12-03', startedAt: '2026-12-03T10:00:00Z', endedAt: '2026-12-03T10:48:00Z', gym: '',
  exercises: [
    { exerciseId: 'a', name: '스쿼트', load: 'weight', sets: [{ id: '1', weight: 100, reps: 12 }, { id: '2', weight: 22.5, reps: 7 }] },
    { exerciseId: 'b', name: '푸시업', load: 'bodyweight', sets: [{ id: '3', weight: null, reps: 10 }] },
    { exerciseId: 'c', name: '도움', load: 'assist', sets: [{ id: '4', weight: 25, reps: 8 }] },
  ],
  memos: [memo('a', '하나'), memo('a', '둘'), memo('z', '안 한 운동')],
}

test('제목과 숫자', () => {
  assert.equal(historyTitle(record), '12월 3일 하체')
  assert.equal(historyStats(record), '48분, 4세트, 1,357.5kg')
  assert.equal(historyStats({ ...record, exercises: [record.exercises[1]] }), '48분, 1세트')
  assert.equal(historyStats({ ...record, exercises: [] }), '48분')
  assert.equal(historyStats({ ...record, endedAt: record.startedAt, exercises: [record.exercises[1]] }), '1세트')
})

test('메모는 그 운동 아래에 모두 두고, 세트를 하지 않은 운동의 메모도 남긴다', () => {
  const held: RecordFile = { ...record, exercises: [...record.exercises,
    { exerciseId: 'd', name: '버티기', load: 'time', sets: [{ id: '5', weight: null, reps: 50 }, { id: '6', weight: null, reps: 30 }] }] }
  assert.deepEqual(historyRows(held), [
    { name: '스쿼트', numbers: '100×12, 22.5×7', memos: ['하나', '둘'] },
    { name: '푸시업', numbers: '10회', memos: [] },
    { name: '도움', numbers: '25×8', memos: [] },
    { name: '버티기', numbers: '50초, 30초', memos: [] },
    { name: 'z 이름', numbers: '', memos: ['안 한 운동'] },
  ])
})

test('그날의 근력운동 기록을 한 순서대로 고른다', () => {
  const later = { ...record, id: 'y', startedAt: '2026-12-03T20:00:00Z' }
  const run: RecordFile = { ...record, id: 'run', kind: 'run', exercises: [], memos: [] }
  assert.deepEqual(recordsOn([later, run, record, { ...record, date: '2026-12-04' }], '2026-12-03').map((r) => r.id), ['x', 'y'])
})

test('러닝은 거리, 시간, 1km마다를 쓰고, 예전에 숫자 없이 적은 것은 열지 않는다', () => {
  const run: RecordFile = { id: 'run', kind: 'run', date: '2026-12-03', startedAt: '2026-12-03T10:00:00Z', endedAt: '2026-12-03T10:40:00Z', gym: '',
    exercises: [{ exerciseId: 'indoor-run', name: '실내 달리기', load: 'cardio', sets: [{ id: '1', weight: null, reps: 1920, speed: 9.4 }] }], memos: [memo('indoor-run', '가벼웠다')] }
  assert.deepEqual([historyTitle(run), historyStats(run)], ['12월 3일 러닝', '5.0km, 32분, 1km마다 6:24'])
  assert.deepEqual(historyRows(run), [{ name: '실내 달리기', numbers: '9.4km/h, 32분', memos: ['가벼웠다'] }])
  assert.deepEqual(recordsOn([run, { ...run, id: 'old', exercises: [], memos: [] }, { ...run, id: 'memo', exercises: [] }], '2026-12-03').map((r) => r.id), ['run', 'memo'])
})
