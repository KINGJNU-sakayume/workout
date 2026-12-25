import assert from 'node:assert/strict'
import { test } from 'node:test'
import { EdgeSwipe, RowSwipe } from '../src/ui/swipe.ts'

/** 손가락이 지나간 자리를 차례로 준다. 마지막 자리에서 뗀다. */
function drag(...points: [number, number][]) {
  const swipe = new EdgeSwipe()
  const [first, ...rest] = points
  swipe.start(...first)
  const shifts = rest.map((p) => swipe.move(...p))
  return { shifts, back: swipe.end() }
}

test('왼쪽 가장자리에서 오른쪽으로 밀면 화면이 따라오고 이전으로 간다', () => {
  assert.deepEqual(drag([8, 400], [30, 402], [120, 405]), { shifts: [22, 112], back: true })
})
test('조금만 밀거나 되돌려 놓고 떼면 그대로 있다', () => {
  assert.equal(drag([8, 400], [50, 400]).back, false)
  assert.equal(drag([8, 400], [200, 400], [30, 400]).back, false)
})
test('가장자리가 아닌 곳에서 시작하면 움직이지 않는다', () => {
  assert.deepEqual(drag([60, 400], [300, 400]), { shifts: [0], back: false })
})
test('위아래로 굴리기 시작했으면 나중에 옆으로 가도 움직이지 않는다', () => {
  assert.deepEqual(drag([8, 400], [10, 430], [200, 430]), { shifts: [0, 0], back: false })
})
test('왼쪽으로는 밀리지 않는다', () => {
  assert.deepEqual(drag([20, 400], [40, 400], [5, 400]), { shifts: [20, 0], back: false })
})
test('도중에 그만두면 이전으로 가지 않고, 다음 밀기는 새로 시작한다', () => {
  const swipe = new EdgeSwipe()
  swipe.start(8, 400); swipe.move(200, 400); swipe.cancel()
  assert.equal(swipe.end(), false)
  swipe.start(8, 400); swipe.move(200, 400)
  assert.equal(swipe.end(), true)
})

function pull(...points: [number, number][]) {
  const swipe = new RowSwipe()
  const [first, ...rest] = points
  swipe.start(...first)
  return { shifts: rest.map((p) => swipe.move(...p)), out: swipe.end() }
}

test('세트 줄은 왼쪽으로 80 넘게 밀고 놓을 때만 빠진다', () => {
  assert.deepEqual(pull([300, 400], [270, 402], [210, 402]), { shifts: [-30, -90], out: true })
  assert.equal(pull([300, 400], [240, 400]).out, false)
  assert.equal(pull([300, 400], [180, 400], [280, 400]).out, false)
})
test('세트 줄은 오른쪽으로 밀거나 위아래로 굴리면 움직이지 않는다', () => {
  assert.deepEqual(pull([100, 400], [250, 400], [0, 400]), { shifts: [0, 0], out: false })
  assert.deepEqual(pull([300, 400], [295, 430], [100, 430]), { shifts: [0, 0], out: false })
})
