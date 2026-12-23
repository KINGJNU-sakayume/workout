import { REST, RUN } from './today.ts'

const LIMITS = {
  routine: { max: 4, message: '네 글자까지 쓸 수 있어요' },
  exercise: { max: 12, message: '열두 글자까지 쓸 수 있어요' },
  gym: { max: 12, message: '열두 글자까지 쓸 수 있어요' },
}
const segmenter = new Intl.Segmenter('ko', { granularity: 'grapheme' })
/** 빈칸과 영문 대소문자는 비교하지 않는다. */
const key = (name: string) => name.normalize('NFC').replace(/\s/g, '').toLowerCase()

/** 이 이름으로 마칠 수 있는지와 알릴 글. `others`에는 지금 고치는 자기 이름을 넣지 않는다. */
export function checkName(kind: keyof typeof LIMITS, text: string, others: string[]): { ok: boolean; message?: string } {
  const name = text.trim()
  const { max, message } = LIMITS[kind]
  if (!name) return { ok: kind === 'gym' }
  if ([...segmenter.segment(name)].length > max) return { ok: false, message }
  if (kind === 'routine' && [RUN, REST].includes(key(name))) return { ok: false, message: '러닝과 휴식은 쓸 수 없어요' }
  if (others.some((other) => key(other) === key(name))) return { ok: false, message: '같은 이름이 있어요' }
  return { ok: true }
}

/** 저장할 링크. 비우면 지운다. */
export function checkLink(text: string): { ok: boolean; message?: string; link?: string } {
  const typed = text.trim()
  if (!typed) return { ok: true, link: undefined }
  const link = /^https?:\/\//i.test(typed) ? typed : `https://${typed}`
  const url = URL.canParse(link) && !/\s/.test(link) ? new URL(link) : undefined
  return url && !url.username && url.hostname.includes('.') ? { ok: true, link } : { ok: false, message: '주소를 확인해 주세요' }
}

export const shortLink = (link: string) => link.replace(/^https:\/\//, '')
