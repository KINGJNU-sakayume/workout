import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PressGuard } from '../src/ui/press.ts'

test('화면이 막 바뀌었으면 잠깐 누름을 받지 않는다', () => {
  let now = 1000
  const guard = new PressGuard(() => now)
  guard.show('work')
  assert.equal(guard.allows(), true) // 처음 보이는 화면은 바로 누를 수 있다
  now += 1000
  guard.show('rest')
  now += 200
  assert.equal(guard.allows(), false)
  guard.show('rest') // 같은 화면을 다시 그려도 시간은 늘지 않는다
  now += 200
  assert.equal(guard.allows(), true)
})
