import { useEffect, useRef, useState } from 'preact/hooks'
import type { RecordFile } from '../domain/types.ts'
import type { Native } from '../native.ts'
import { drawShareImage } from '../shareImage.ts'
import { Check, Notice } from '../ui/parts.tsx'

export function Summary({ record, native, onClose }: { record: RecordFile; native: Native; onClose: () => void }) {
  const [png, setPng] = useState<string>()
  const [photo, setPhoto] = useState<'saved' | 'denied'>()
  const saving = useRef(false)
  useEffect(() => { void drawShareImage(record).then(setPng) }, [record])

  const save = async () => {
    if (!png || photo === 'saved' || saving.current) return
    saving.current = true
    try {
      setPhoto(await native.savePhoto(png))
    } catch { /* 저장되지 않았으면 버튼이 그대로라 다시 누를 수 있다 */ }
    saving.current = false
  }
  const nameOf = (id: string) => record.exercises.find((e) => e.exerciseId === id)?.name
  return (
    <div class="screen summary">
      <div class="body">
        <h1>오늘 {record.routineName} 요약</h1>
        <div class="scroll">
          <img alt={`${record.routineName} 요약 이미지`} src={png && `data:image/png;base64,${png}`} />
          <div class="buttons">
            <button class="second blue" onClick={() => png && void native.share(png).catch(() => {})}>공유하기</button>
            {photo === 'saved' ? <button class="second quiet"><Check />저장했어요</button>
              : <button class="second soft" onClick={() => void save()}>사진에 저장</button>}
          </div>
          {photo === 'denied' && <Notice must button="설정 열기" onPress={() => void native.openSettings()}>사진 권한이 꺼져 있어 저장하지 못했어요.</Notice>}
          {record.memos.length > 0 && <h2>클로드가 볼 메모 {record.memos.length}개</h2>}
          {record.memos.map((m) => <p key={m.id}><b>{nameOf(m.exerciseId)}</b>{m.text}</p>)}
        </div>
        <button class="second" onClick={onClose}>완료</button>
      </div>
    </div>
  )
}
