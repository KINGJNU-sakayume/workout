import type { ComponentChildren } from 'preact'
import { useEffect, useLayoutEffect, useState } from 'preact/hooks'
import { presses } from './press.ts'

/** 화면이 켜져 있는 동안만 다시 그린다. 시간은 늘 지금 시각에서 새로 계산한다. */
export function useNow(now: () => Date): number {
  const [, tick] = useState(0)
  useEffect(() => {
    const draw = () => tick((n) => n + 1)
    const timer = setInterval(draw, 200)
    document.addEventListener('visibilitychange', draw)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', draw) }
  }, [])
  return now().getTime()
}

/** 지금 보이는 화면이나 아래 패널의 이름. 바뀌면 잠깐 누름을 받지 않는다. */
export function useScreen(kind: string): void {
  useLayoutEffect(() => presses.show(kind), [kind])
}

export const Check = () => (
  <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
    <path d="M3.5 9.5l3.6 3.6L14.5 5.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" />
  </svg>
)
export const Down = () => (
  <svg width="12" height="8" viewBox="0 0 12 8" aria-hidden="true">
    <path d="M1.5 1.5L6 6l4.5-4.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
  </svg>
)

/** 버튼이 없으면 알아둘 것이다. */
export function Notice({ must, button, onPress, children }: { must?: boolean; button?: string; onPress?: () => void; children: ComponentChildren }) {
  return <div role="status" class={must ? 'notice must' : button ? 'notice' : 'notice know'}><span>{children}</span>{button && <button onClick={onPress}>{button}</button>}</div>
}

/** 왼쪽 위의 돌아가기. 화살표 옆에 도착하는 곳의 이름을 쓴다. */
export const Back = ({ onPress, children }: { onPress: () => void; children: ComponentChildren }) => (
  <div class="bar">
    <button type="button" class="text back" data-back onClick={onPress}>
      <svg width="10" height="17" viewBox="0 0 10 17" aria-hidden="true"><path d="M8.5 1.5L1.5 8.5l7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" /></svg>
      <span>{children}</span>
    </button>
  </div>
)

/** 고친 것을 버리고 돌아간다. 폼 안에서도 폼을 보내지 않는다. */
export const Cancel = ({ onPress }: { onPress: () => void }) => (
  <div class="bar"><button type="button" class="text" data-back onClick={onPress}>취소</button></div>
)
