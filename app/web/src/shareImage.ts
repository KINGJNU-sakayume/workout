import { summary } from './domain/summary.ts'
import type { RecordFile } from './domain/types.ts'

// 값은 DESIGN.md의 `공유 이미지`. 540×675로 그리고 두 배로 내보낸다.
const WIDTH = 540
const HEIGHT = 675
const LEFT = 36
const RIGHT = WIDTH - LEFT
const TOP = 32
const GAP = 3
const CARDIO_LINE = 29
const korean = (weight: number, size: number) => `${weight} ${size}px Plex`
const digits = (weight: number, size: number) => `${weight} ${size}px Barlow, Plex`

/** PNG를 base64로 돌려준다. 메모와 심박수는 넣지 않는다. */
export async function drawShareImage(record: RecordFile): Promise<string> {
  await Promise.all([korean(500, 16), korean(600, 16), korean(700, 84), korean(400, 14), digits(600, 20), digits(700, 46)]
    .map((font) => document.fonts.load(font, '가1')))
  const canvas = document.createElement('canvas')
  canvas.width = WIDTH * 2
  canvas.height = HEIGHT * 2
  const c = canvas.getContext('2d')!
  c.scale(2, 2)
  c.fillStyle = '#1D4ED8'
  c.fillRect(0, 0, WIDTH, HEIGHT)
  c.textBaseline = 'middle'

  const text = (value: string, x: number, middle: number, font: string, align: CanvasTextAlign = 'left', color = '#FFFFFF', max?: number) => {
    c.font = font
    c.textAlign = align
    c.fillStyle = color
    c.fillText(value, x, middle, max)
    return c.measureText(value).width
  }
  const { minutes, sets, volume, rows, cardio } = summary(record)

  // 머리: 루틴 이름과 날짜
  // 이름이 길면 날짜를 가리지 않게 글자를 줄인다.
  const name = record.routineName ?? ''
  c.letterSpacing = '-3.36px'
  c.font = korean(700, 84)
  const shrink = Math.min(1, 310 / c.measureText(name).width)
  c.letterSpacing = `${-3.36 * shrink}px`
  text(name, LEFT, TOP + 44, korean(700, 84 * shrink))
  c.letterSpacing = '0px'
  const [year, month, day] = record.date.split('-').map(Number)
  const weekday = '일월화수목금토'[new Date(year, month - 1, day).getDay()]
  text(`${year}년 ${month}월 ${day}일`, RIGHT, TOP + 52, korean(500, 16), 'right')
  text(`${weekday}요일`, RIGHT, TOP + 76, korean(500, 16), 'right')

  // 운동이 많으면 줄 높이와 간격을 줄여 한 장에 담는다.
  const full = Math.max(0, rows.length * 71 - 9)
  // 유산소는 블록 없이 맨 아래에 이름과 숫자 한 줄이다.
  const lines = cardio.length && cardio.length * CARDIO_LINE - 5 + (rows.length ? 13 : 0)
  const room = HEIGHT - TOP * 2 - 88 - 75 - (lines ? 69 : 41) - lines
  const k = Math.min(1, room / Math.max(1, full))
  const rowsTop = HEIGHT - TOP - lines - full * k

  // 숫자 셋
  const statTop = TOP + 88 + (rowsTop - TOP - 88 - 75) / 2
  const stats = [[`${minutes ?? '–'}`, ' 분', '운동 시간'], [`${sets}`, ' 세트', '완료'], [volume.toLocaleString('ko-KR'), ' kg', '들어 올린 무게']]
  const widths = stats.map(([value, unit, label]) => {
    c.font = digits(700, 46)
    const number = c.measureText(value).width
    c.font = digits(600, 20)
    const both = number + c.measureText(unit).width
    c.font = korean(400, 14)
    return { number, all: Math.max(both, c.measureText(label).width) }
  })
  const between = (RIGHT - LEFT - widths.reduce((sum, w) => sum + w.all, 0)) / 2
  let x = LEFT
  stats.forEach(([value, unit, label], i) => {
    c.textBaseline = 'alphabetic'
    text(value, x, statTop + 41, digits(700, 46))
    text(unit, x + widths[i].number, statTop + 41, digits(600, 20))
    c.textBaseline = 'middle'
    text(label, x, statTop + 68, korean(400, 14))
    x += widths[i].all + between
  })

  // 운동마다 세트 블록 한 줄
  const mostSets = Math.max(1, ...rows.map((row) => row.blocks.length))
  const usable = RIGHT - LEFT - GAP * Math.max(3, mostSets - 1)
  rows.forEach((row, i) => {
    const top = rowsTop + i * 71 * k
    text(row.name, LEFT, top + 11 * k, korean(600, 16 * k), 'left', '#FFFFFF', 320)
    if (i === 0) text('세트마다 kg×횟수', RIGHT, top + 11 * k, korean(500, 14 * k), 'right')
    const font = digits(700, 19 * k)
    c.font = font
    // 좁아도 글자는 들어가게 하고, 그래서 넘치면 줄 전체를 줄인다.
    const wanted = row.blocks.map((b) => Math.max(b.width * usable, c.measureText(b.text).width + 10))
    const fit = Math.min(1, usable / wanted.reduce((sum, w) => sum + w, 0))
    let left = LEFT
    row.blocks.forEach((block, j) => {
      const width = wanted[j] * fit
      c.fillStyle = '#FFFFFF'
      c.beginPath()
      c.roundRect(left, top + 26 * k, width, 36 * k, 7 * k)
      c.fill()
      text(block.text, left + width / 2, top + 45 * k, font, 'center', '#163BA3', width - 4)
      left += width + GAP
    })
  })
  cardio.forEach((line, i) => {
    const middle = HEIGHT - TOP - 12 - (cardio.length - 1 - i) * CARDIO_LINE
    text(line.name, LEFT, middle, korean(600, 16), 'left', '#FFFFFF', 200)
    text(line.text, RIGHT, middle, digits(600, 19), 'right', '#FFFFFF', RIGHT - LEFT - 210)
  })
  return canvas.toDataURL('image/png').split(',')[1]
}
