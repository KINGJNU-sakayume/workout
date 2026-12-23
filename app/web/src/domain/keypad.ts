// 키패드로 쓰는 무게와 횟수.
const fits = { weight: /^\d{0,3}(\.\d?)?$/, reps: /^\d{0,3}$/ }

/** 쓸 수 없는 글자가 들어오면 앞의 글을 그대로 둔다. 쉼표를 소수점으로 쓰는 키패드도 있다. */
export function typed(before: string, after: string, kind: 'weight' | 'reps'): string {
  const text = after.replace(',', '.')
  return fits[kind].test(text) ? text : before
}

/** 확인할 수 있는 숫자. 0이나 빈칸이면 null이다. */
export function valueOf(text: string): number | null {
  const value = Number(text)
  return value > 0 ? value : null
}
