import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkLink, checkName, shortLink } from '../src/domain/names.ts'

const same = { ok: false, message: '같은 이름이 있어요' }

test('루틴 이름을 하체에서 하체로 완료: 알림이 없다', () => {
  // 자기 이름은 비교할 이름에 넣지 않는다.
  assert.deepEqual(checkName('routine', '하체', ['상체']), { ok: true })
})

test('다른 루틴이 있는데 빈칸을 넣어 씀: 같은 이름이 있어요', () => {
  assert.deepEqual(checkName('routine', ' 하체 ', ['상체', '하체']), same)
  assert.deepEqual(checkName('routine', '하 체', ['하체']), same)
})

test('영문 대소문자와 한글을 저장한 방식이 달라도 같은 이름이다', () => {
  assert.deepEqual(checkName('routine', 'push', ['Push']), same)
  assert.deepEqual(checkName('exercise', '푸시업'.normalize('NFD'), ['푸시업']), same)
})

test('가슴삼두근을 씀: 알리고 버튼은 눌러지지 않는다', () => {
  assert.deepEqual(checkName('routine', '가슴삼두근', []), { ok: false, message: '네 글자까지 쓸 수 있어요' })
  assert.deepEqual(checkName('routine', '가슴삼두 ', []), { ok: true })
})

test('운동과 헬스장은 열두 글자까지다', () => {
  for (const kind of ['exercise', 'gym'] as const) {
    assert.deepEqual(checkName(kind, '가'.repeat(12), []), { ok: true })
    assert.deepEqual(checkName(kind, '가'.repeat(13), []), { ok: false, message: '열두 글자까지 쓸 수 있어요' })
  }
})

test('비어 있으면 글 없이 막고, 헬스장만 비울 수 있다', () => {
  assert.deepEqual(checkName('routine', '  ', []), { ok: false })
  assert.deepEqual(checkName('exercise', '', []), { ok: false })
  assert.deepEqual(checkName('gym', '', []), { ok: true })
})

test('러닝과 휴식은 루틴에만 쓸 수 없다', () => {
  for (const name of ['러닝', ' 휴식', '러 닝']) {
    assert.deepEqual(checkName('routine', name, []), { ok: false, message: '러닝과 휴식은 쓸 수 없어요' })
  }
  assert.deepEqual(checkName('exercise', '러닝', []), { ok: true })
})

test('화면에 보이는 글자 하나를 1로 센다', () => {
  assert.deepEqual(checkName('routine', '👨‍👩‍👧👍🏽가나', []), { ok: true })
  assert.deepEqual(checkName('routine', '가슴삼두'.normalize('NFD'), []), { ok: true })
})

test('영상 링크: https://를 붙여 저장하고, 비울 수 있다', () => {
  assert.deepEqual(checkLink(' youtu.be/예시 '), { ok: true, link: 'https://youtu.be/예시' })
  assert.deepEqual(checkLink('https://youtu.be/a?t=1'), { ok: true, link: 'https://youtu.be/a?t=1' })
  assert.deepEqual(checkLink('HTTP://youtu.be/a'), { ok: true, link: 'HTTP://youtu.be/a' })
  assert.deepEqual(checkLink('  '), { ok: true, link: undefined })
})

test('영상 링크: 주소가 아니면 알린다', () => {
  for (const text of ['스쿼트 영상', '영상', 'javascript:alert(1)', 'https://', 'youtu.be/a b', 'file:///a.b']) {
    assert.deepEqual(checkLink(text), { ok: false, message: '주소를 확인해 주세요' }, text)
  }
})

test('영상 링크는 https:// 없이 보여준다', () => {
  assert.equal(shortLink('https://youtube.com/watch?v=a'), 'youtube.com/watch?v=a')
  assert.equal(shortLink('http://a.kr'), 'http://a.kr')
})
