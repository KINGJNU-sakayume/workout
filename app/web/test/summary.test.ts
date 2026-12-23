import assert from 'node:assert/strict'
import { test } from 'node:test'
import { summary } from '../src/domain/summary.ts'
import type { Load, RecordFile, SetNumbers } from '../src/domain/types.ts'

type Row = [string, Load, [number | null, number][]]
const record = (...rows: Row[]): RecordFile => ({
  id: 'x', kind: 'routine', date: '2026-12-23', startedAt: '2026-12-23T10:00:00Z', endedAt: '2026-12-23T10:48:10Z', gym: '', memos: [],
  exercises: rows.map(([name, load, sets]) => ({ exerciseId: name, name, load,
    sets: sets.map(([weight, reps], i): SetNumbers & { id: string } => ({ id: `${i}`, weight, reps })) })),
})
const total = (row: { blocks: { width: number }[] }) => row.blocks.reduce((sum, b) => sum + b.width, 0)

test('그림 24의 운동을 그대로 합친다', () => {
  const s = summary(record(
    ['고블릿 스쿼트', 'weight', [[16, 12], [16, 12], [16, 12]]],
    ['레그 익스텐션', 'weight', [[40, 12], [40, 7], [35, 10]]],
    ['라잉 레그컬', 'weight', [[30, 12], [30, 12], [30, 11]]],
    ['힙 어브덕션', 'weight', [[45, 15], [45, 15]]],
    ['힙 어덕션', 'weight', [[45, 15], [45, 14]]],
  ))
  assert.deepEqual([s.minutes, s.sets, s.volume], [48, 13, 5391])
  assert.equal(s.rows[1].blocks[1].text, '40×7')
  assert.equal(total(s.rows[3]), 1)
  assert.ok(Math.abs(s.rows[0].blocks[0].width - 192 / 1350) < 1e-9)
})

test('도와주는 무게와 맨몸은 합에서 빠지고 횟수로 그린다', () => {
  const s = summary(record(
    ['가', 'weight', [[10, 10]]], ['나', 'assist', [[30, 10], [30, 8]]], ['다', 'bodyweight', [[null, 9]]],
  ))
  assert.deepEqual([s.sets, s.volume], [4, 100])
  assert.deepEqual(s.rows[1].blocks.map((b) => b.text), ['10회', '8회'])
  assert.equal(total(s.rows[1]), 1)
  assert.equal(s.rows[2].blocks[0].width, 0.5)
})

test('무게를 적지 않은 세트도 그릴 수 있다', () => {
  const s = summary(record(['가', 'weight', [[null, 10]]]))
  assert.deepEqual(s.rows[0].blocks, [{ text: '10회', width: 1 }])
  assert.equal(s.volume, 0)
})

test('유산소는 세트 수와 막대에 넣지 않고 한 줄씩 쓴다', () => {
  const strength: Row = ['맨몸', 'bodyweight', [[null, 10], [null, 10]]]
  const s = summary({ ...record(strength), exercises: [
    { exerciseId: 'c', name: '사이클', load: 'cardio', sets: [{ id: '1', weight: null, reps: 300, distance: 2 }] }, ...record(strength).exercises,
    { exerciseId: 'w', name: '걷기', load: 'cardio', sets: [{ id: '2', weight: null, reps: 1200, incline: 10, speed: 5 }] },
  ] })
  assert.deepEqual([s.sets, s.rows.length, s.rows[0].blocks[0].width], [2, 1, 0.5])
  assert.deepEqual(s.cardio, [{ name: '사이클', text: '5분, 2.0km' }, { name: '걷기', text: '10%, 5.0km/h, 20분' }])
})
