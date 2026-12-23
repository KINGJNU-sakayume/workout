import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { numbersText } from '../domain/text.ts'
import type { Store } from '../store.ts'
import type { WatchLink } from '../watch.ts'
import { RestPill } from '../ui/Panels.tsx'
import { Notice, useNow, useScreen } from '../ui/parts.tsx'

type Props = { store: Store; watch: WatchLink; now: () => Date; index: number; draft: string; onDraft: (text: string) => void; onClose: () => void }

export function Memo({ store, watch, now, index, draft, onDraft, onClose }: Props) {
  useScreen('memo')
  const [failed, setFailed] = useState(false)
  const saving = useRef(false)
  const time = useNow(now)
  const a = store.active!
  const { exercise, sets } = a.exercises[index]
  const done = sets.filter((s) => s.done)
  const last = done.at(-1)

  const field = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => field.current?.focus(), [])
  useEffect(() => watch.hold(), [watch])

  const save = async () => {
    if (saving.current || !draft.trim()) return
    saving.current = true
    const saved = await store.saveMemo(draft, index)
    saving.current = false
    if (!saved) return setFailed(true)
    onDraft('')
    onClose()
  }
  return (
    <div class="screen memo">
      <div class="body">
        <div class="bar"><button class="text" data-back onClick={onClose}>닫기</button><RestPill a={a} now={time} /></div>
        <h1>{exercise.name} 메모</h1>
        <div class="small">{last && `${done.length}세트를 마치고, ${numbersText(last, exercise.load)}`}</div>
        <textarea aria-label="메모" ref={field} value={draft} onInput={(e) => { onDraft(e.currentTarget.value); setFailed(false) }} />
        {failed ? <Notice must button="다시 저장" onPress={() => void save()}>메모를 폰에 저장하지 못했어요. 쓴 내용은 그대로 있어요.</Notice>
          : <button class="save" onClick={() => void save()}>메모 저장</button>}
      </div>
    </div>
  )
}
