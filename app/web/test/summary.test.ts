import assert from 'node:assert/strict'
import { test } from 'node:test'
import { shareRows, summary } from '../src/domain/summary.ts'
import type { Load, RecordFile, SetNumbers } from '../src/domain/types.ts'

type Row = [string, Load, [number | null, number][]]
const record = (...rows: Row[]): RecordFile => ({
  id: 'x', kind: 'routine', date: '2026-12-23', startedAt: '2026-12-23T10:00:00Z', endedAt: '2026-12-23T10:48:10Z', gym: '', memos: [],
  exercises: rows.map(([name, load, sets]) => ({ exerciseId: name, name, load,
    sets: sets.map(([weight, reps], i): SetNumbers & { id: string } => ({ id: `${i}`, weight, reps })) })),
})

test('걸린 시간, 세트, 들어 올린 무게를 합친다', () => {
  const s = summary(record(
    ['고블릿 스쿼트', 'weight', [[16, 12], [16, 12], [16, 12]]],
    ['레그 익스텐션', 'weight', [[40, 12], [40, 7], [35, 10]]],
    ['어시스트 풀업', 'assist', [[30, 10]]], ['맨몸', 'bodyweight', [[null, 9]]], ['빈 무게', 'weight', [[null, 10]]], ['사이클', 'cardio', [[null, 300]]],
  ))
  assert.deepEqual([s.minutes, s.sets, s.volume], [48, 9, 1686])
})

test('결과 이미지에는 한 순서대로 무게와 세트 수, 횟수를 쓴다', () => {
  const cardio = (name: string, more: object) => ({ exerciseId: name, name, load: 'cardio' as const, sets: [{ id: name, weight: null, reps: 300, ...more }] })
  const strength = record(
    ['레그 프레스', 'weight', [[45, 8], [40, 10], [40, 10]]], ['풀업', 'assist', [[20, 8], [20, 7]]], ['푸쉬업', 'bodyweight', [[null, 12], [null, 10]]],
    ['플랭크', 'time', [[null, 30], [null, 30], [null, 22]]], ['빈 무게', 'weight', [[null, 10]]],
  )
  const rows = shareRows({ ...strength, exercises: [cardio('사이클', { distance: 2 }), ...strength.exercises, cardio('걷기', { incline: 10, speed: 5 })] })
  assert.deepEqual(rows.map((r) => [r.name, ...r.lines.map((l) => `${l.main} | ${l.side}`)]), [
    ['사이클', '5분 | 2.0km'], ['레그 프레스', '45kg 1세트 | 8회', '40kg 2세트 | 10, 10회'], ['풀업', '20kg 도움 2세트 | 8, 7회'],
    ['푸쉬업', '2세트 | 12, 10회'], ['플랭크', '30초 2세트 | ', '22초 1세트 | '], ['빈 무게', '1세트 | 10회'], ['걷기', '5분 | 10%, 5.0km/h'],
  ])
})
