// 키패드로 쓰는 숫자.
import type { Dial } from './cardio.ts'

export type PadKind = 'weight' | 'reps' | Dial
const fits: Record<PadKind, RegExp> = {
  weight: /^\d{0,3}(\.\d?)?$/, reps: /^\d{0,3}$/,
  incline: /^\d{0,2}(\.\d?)?$/, speed: /^\d{0,2}(\.\d?)?$/, minutes: /^\d{0,2}$/, distance: /^\d{0,3}(\.\d?)?$/,
}
export const isWhole = (kind: PadKind) => kind === 'reps' || kind === 'minutes'

/** 쓸 수 없는 글자가 들어오면 앞의 글을 그대로 둔다. 쉼표를 소수점으로 쓰는 키패드도 있다. */
export function typed(before: string, after: string, kind: PadKind): string {
  const text = after.replace(',', '.')
  return fits[kind].test(text) ? text : before
}

/** 확인할 수 있는 숫자. 0이나 빈칸이면 null이다. 경사는 0도 쓴다. */
export function valueOf(text: string, kind?: PadKind): number | null {
  const value = Number(text)
  return value > 0 || (kind === 'incline' && text !== '' && value === 0) ? value : null
}
