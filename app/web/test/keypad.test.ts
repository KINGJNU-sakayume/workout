import assert from 'node:assert/strict'
import { test } from 'node:test'
import { typed, valueOf } from '../src/domain/keypad.ts'

test('무게는 소수 첫째 자리까지 쓸 수 있다', () => {
  assert.equal(typed('22.', '22.5', 'weight'), '22.5')
  assert.equal(typed('22.5', '22.55', 'weight'), '22.5')
  assert.equal(typed('22', '22,', 'weight'), '22.')
  assert.equal(typed('22.5', '22.5.', 'weight'), '22.5')
})

test('횟수는 정수만 쓸 수 있다', () => {
  assert.equal(typed('1', '12', 'reps'), '12')
  assert.equal(typed('12', '12.', 'reps'), '12')
})

test('숫자가 아닌 글과 네 자리 수는 들어가지 않고, 모두 지울 수는 있다', () => {
  assert.equal(typed('40', '40kg', 'weight'), '40')
  assert.equal(typed('100', '1000', 'weight'), '100')
  assert.equal(typed('4', '', 'weight'), '')
})

test('0이나 빈칸은 확인할 수 없다', () => {
  assert.deepEqual(['', '0', '0.0', '.', '0.5', '40.', '22.5'].map((text) => valueOf(text)), [null, null, null, null, 0.5, 40, 22.5])
})
