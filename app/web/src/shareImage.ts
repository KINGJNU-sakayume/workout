import { shareRows } from './domain/summary.ts'
import type { RecordFile } from './domain/types.ts'

// 아이폰 15 프로의 전체 화면(393×852)으로 그리고 세 배로 내보낸다. 값은 DESIGN-ADDED-3.md의 `결과 이미지`.
const WIDTH = 393
const HEIGHT = 852
const LEFT = 24
const RIGHT = WIDTH - LEFT
const TOP = 56
const BOTTOM = HEIGHT - 30
const HEAD = 80
const BLUE = '#103557'
const WHITE = '#FFFFFF'
const korean = (size: number) => `700 ${size}px Plex`
const digits = (size: number) => `700 ${size}px Barlow, Plex`

type Sizes = { above: number; below: number; nameLine: number; name: number; line: number; main: number; side: number }
const LARGE: Sizes = { above: 9, below: 10, nameLine: 26, name: 19, line: 42, main: 38, side: 34 }
/** 운동이 11개인 날의 크기. 그 사이는 고르게 줄고, 더 많으면 이것을 비율대로 줄인다. */
const SMALL: Sizes = { above: 4, below: 5, nameLine: 20, name: 15, line: 29, main: 28, side: 27 }
const BORDER = 2
/** 운동이 적은 날에 줄 사이가 너무 벌어지지 않게 한다. */
const MOST_GAP = 28

function sizesFor(rows: number, lines: number, room: number): Sizes {
  const height = (s: Sizes) => rows * (BORDER + s.above + s.below + s.nameLine) + lines * s.line
  const [large, small] = [height(LARGE), height(SMALL)]
  const toSmall = large <= room ? 0 : Math.min(1, (large - room) / (large - small))
  const shrink = Math.min(1, room / small)
  const keys = Object.keys(LARGE) as (keyof Sizes)[]
  return Object.fromEntries(keys.map((k) => [k, (LARGE[k] + (SMALL[k] - LARGE[k]) * toSmall) * (toSmall === 1 ? shrink : 1)])) as Sizes
}

/** PNG를 base64로 돌려준다. 메모와 심박수는 넣지 않는다. */
export async function drawShareImage(record: RecordFile): Promise<string> {
  await Promise.all([korean(64), digits(38)].map((font) => document.fonts.load(font, '가1')))
  const canvas = document.createElement('canvas')
  canvas.width = WIDTH * 3
  canvas.height = HEIGHT * 3
  const c = canvas.getContext('2d')!
  c.scale(3, 3)
  c.fillStyle = BLUE
  c.fillRect(0, 0, WIDTH, HEIGHT)
  c.fillStyle = WHITE
  const wide = (value: string, font: string) => {
    c.font = font
    return c.measureText(value).width
  }
  /** 가운데 높이(middle)나 밑줄(baseline)에 맞춰 쓴다. */
  const text = (value: string, x: number, y: number, font: string, align: CanvasTextAlign = 'left', baseline: CanvasTextBaseline = 'middle', max?: number) => {
    c.font = font
    c.textAlign = align
    c.textBaseline = baseline
    c.fillText(value, x, y, max)
  }

  // 머리: 루틴 이름과 날짜. 이름이 길면 날짜를 가리지 않게 글자를 줄인다.
  const [year, month, day] = record.date.split('-').map(Number)
  const date = `${month}월 ${day}일`
  const name = record.routineName ?? ''
  const nameRoom = RIGHT - LEFT - wide(date, korean(17)) - 16
  c.letterSpacing = '-2.56px'
  const nameSize = 64 * Math.min(1, nameRoom / wide(name, korean(64)))
  c.letterSpacing = `${-0.04 * nameSize}px`
  text(name, LEFT, TOP + 34, korean(nameSize))
  c.letterSpacing = '0px'
  text(date, RIGHT, TOP + 26, korean(17), 'right')
  text(`${'일월화수목금토'[new Date(year, month - 1, day).getDay()]}요일`, RIGHT, TOP + 50, korean(17), 'right')

  // 한 순서대로 운동 이름, 그 아래에 무게와 세트 수, 오른쪽에 횟수
  const rows = shareRows(record)
  const lines = rows.reduce((sum, row) => sum + row.lines.length, 0)
  const room = BOTTOM - TOP - HEAD
  const s = sizesFor(rows.length, lines, room)
  const used = rows.length * (BORDER + s.above + s.below + s.nameLine) + lines * s.line
  const gap = Math.min(MOST_GAP, Math.max(0, room - used) / Math.max(1, rows.length - 1))
  let y = TOP + HEAD
  for (const row of rows) {
    c.fillStyle = 'rgba(255, 255, 255, 0.3)'
    c.fillRect(LEFT, y, RIGHT - LEFT, BORDER)
    c.fillStyle = WHITE
    y += BORDER + s.above
    text(row.name, LEFT, y + s.nameLine / 2, korean(s.name), 'left', 'middle', RIGHT - LEFT)
    y += s.nameLine
    for (const { main, side } of row.lines) {
      // 세트가 많아 한 줄에 안 들어가면 두 글자를 함께 줄인다.
      const needed = wide(main, digits(s.main)) + (side ? 14 + wide(side, digits(s.side)) : 0)
      const fit = Math.min(1, (RIGHT - LEFT) / needed)
      const base = y + s.line * 0.79
      text(main, LEFT, base, digits(s.main * fit), 'left', 'alphabetic')
      text(side, RIGHT, base, digits(s.side * fit), 'right', 'alphabetic')
      y += s.line
    }
    y += s.below + gap
  }
  return canvas.toDataURL('image/png').split(',')[1]
}
