import { useEffect, useRef, useState } from 'preact/hooks'

type Item = { id: string; name: string; small?: string }
type Drag = { id: string; from: number; to: number; y: number }
const EDGE = 56

/** 빼고, 손잡이를 끌어 옮기는 목록. 놓을 때 한 번만 옮긴다. */
export function SortList({ items, canRemove = true, onRemove, onMove }: {
  items: Item[]; canRemove?: boolean; onRemove: (id: string) => void; onMove: (id: string, toIndex: number) => void
}) {
  const list = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const stop = useRef<(() => void) | undefined>(undefined)
  useEffect(() => () => stop.current?.(), [])

  const begin = (e: PointerEvent, from: number) => {
    if (stop.current || !e.isPrimary) return
    const handle = e.currentTarget as HTMLElement
    const { id } = items[from]
    const scroller = list.current!.closest('.scroll')!
    const { height } = list.current!.children[from].getBoundingClientRect()
    const start = e.clientY + scroller.scrollTop
    let pointer = e.clientY
    let now: Drag = { id, from, to: from, y: 0 }
    let frame = 0
    handle.setPointerCapture(e.pointerId)

    const draw = () => {
      const y = Math.min((items.length - 1 - from) * height, Math.max(-from * height, pointer + scroller.scrollTop - start))
      if (now.y !== y) setDrag(now = { id, from, to: from + Math.round(y / height), y })
    }
    // 긴 목록은 위아래 끝에 가까이 끌면 따라 움직인다.
    const roll = () => {
      const { top, bottom } = scroller.getBoundingClientRect()
      const by = pointer < top + EDGE ? -6 : pointer > bottom - EDGE ? 6 : 0
      if (by) { scroller.scrollTop += by; draw() }
      frame = requestAnimationFrame(roll)
    }
    const move = (m: PointerEvent) => { pointer = m.clientY; draw() }
    const end = (keep: boolean) => {
      stop.current?.()
      setDrag(null)
      if (keep && now.to !== from) onMove(id, now.to)
    }
    const up = () => end(true)
    const cancel = () => end(false)
    stop.current = () => {
      cancelAnimationFrame(frame)
      handle.removeEventListener('pointermove', move)
      handle.removeEventListener('pointerup', up)
      handle.removeEventListener('pointercancel', cancel)
      stop.current = undefined
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', up)
    handle.addEventListener('pointercancel', cancel)
    setDrag(now)
    frame = requestAnimationFrame(roll)
  }

  const shift = (i: number) => {
    if (!drag) return undefined
    if (i === drag.from) return `translateY(${drag.y}px)`
    if (i > drag.from && i <= drag.to) return 'translateY(-100%)'
    if (i < drag.from && i >= drag.to) return 'translateY(100%)'
    return undefined
  }
  return (
    <div ref={list} class={drag ? 'sort dragging' : 'sort'}>
      {items.map(({ id, name, small }, i) => (
        <div key={id} class={drag?.id === id ? 'sort-row held' : 'sort-row'} style={{ transform: shift(i) }}>
          <button class="minus" aria-label={`${name} 빼기`} disabled={!canRemove} onClick={() => onRemove(id)}>
            <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="currentColor" /><path d="M7 12h10" stroke="#FFFFFF" stroke-width="2.4" stroke-linecap="round" /></svg>
          </button>
          <span><b>{name}</b>{small && <small>{small}</small>}</span>
          <span class="handle" aria-hidden="true" onPointerDown={(e) => begin(e, i)}>
            <svg width="20" height="14" viewBox="0 0 20 14"><path d="M2 2h16M2 7h16M2 12h16" stroke="#8494A3" stroke-width="2" stroke-linecap="round" /></svg>
          </span>
          {/* 끌 수 없는 화면 읽기 기능이 쓰는 버튼. 눈에는 보이지 않는다. */}
          <span class="spoken">
            {i > 0 && <button onClick={() => onMove(id, i - 1)}>{name} 위로 옮기기</button>}
            {i < items.length - 1 && <button onClick={() => onMove(id, i + 1)}>{name} 아래로 옮기기</button>}
          </span>
        </div>
      ))}
    </div>
  )
}
