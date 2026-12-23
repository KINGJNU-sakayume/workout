import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { numbersText } from '../domain/text.ts'
import type { Store } from '../store.ts'
import { RestPill } from '../ui/Panels.tsx'
import { Notice, useNow } from '../ui/parts.tsx'

type Props = { store: Store; now: () => Date; draft: string; onDraft: (text: string) => void; onClose: () => void }

export function Memo({ store, now, draft, onDraft, onClose }: Props) {
  const [failed, setFailed] = useState(false)
  const saving = useRef(false)
  const [height, setHeight] = useState<number>()
  const time = useNow(now)
  const a = store.active!
  const { exercise, sets } = a.exercises[a.current]
  const done = sets.filter((s) => s.done)
  const last = done.at(-1)

  const field = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => field.current?.focus(), [])
  // 키보드가 올라오면 남은 높이에 맞춘다.
  useEffect(() => {
    const view = window.visualViewport
    const fit = () => { setHeight(view?.height); window.scrollTo(0, 0) }
    view?.addEventListener('resize', fit)
    return () => view?.removeEventListener('resize', fit)
  }, [])

  const save = async () => {
    if (saving.current || !draft.trim()) return
    saving.current = true
    const saved = await store.saveMemo(draft)
    saving.current = false
    if (!saved) return setFailed(true)
    onDraft('')
    onClose()
  }
  return (
    <div class="screen memo" style={{ height }}>
      <div class="body">
        <div class="bar"><button class="text" onClick={onClose}>닫기</button><RestPill a={a} now={time} /></div>
        <h1>{exercise.name} 메모</h1>
        <div class="small">{last && `${done.length}세트를 마치고, ${numbersText(last)}`}</div>
        <textarea aria-label="메모" ref={field} value={draft} onInput={(e) => { onDraft(e.currentTarget.value); setFailed(false) }} />
        {failed ? <Notice must button="다시 저장" onPress={() => void save()}>메모를 폰에 저장하지 못했어요. 쓴 내용은 그대로 있어요.</Notice>
          : <button class="save" onClick={() => void save()}>메모 저장</button>}
      </div>
    </div>
  )
}
