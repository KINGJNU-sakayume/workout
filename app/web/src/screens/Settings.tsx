import { checkName } from '../domain/names.ts'
import type { Native } from '../native.ts'
import type { Store } from '../store.ts'
import { Line, TextPage, Title } from '../ui/pages.tsx'
import { useScreen } from '../ui/parts.tsx'

/** 12월 30일 19:08 */
const expiry = (at: number) => {
  const d = new Date(at)
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`
}

export function Settings({ store, native, expires, onExercises, onGym }: { store: Store; native: Native; /** 앱이 만료되는 시각. 읽을 수 없으면 null이다. */ expires: number | null; onExercises: () => void; onGym: () => void }) {
  useScreen('settings')
  const { gym, restAlarm = true, renewalAlarm = true } = store.state
  const toggle = () => {
    store.edit((s) => ({ ...s, restAlarm: !restAlarm }))
    if (!restAlarm) void native.askForAlarm().catch(() => {})
  }
  return (
    <div class="body tab-page">
      <Title>설정</Title>
      <div class="scroll grow lines settings">
        <Line name="운동 목록" onPress={onExercises} />
        <Line name="헬스장 이름" small={gym || '없음'} onPress={onGym} />
        <button class="switch" role="switch" aria-checked={restAlarm} onClick={toggle}><b>쉬는 시간 알림</b><i aria-hidden="true" /></button>
        {expires !== null && (
          <button class="switch" role="switch" aria-checked={renewalAlarm} onClick={() => store.edit((s) => ({ ...s, renewalAlarm: !renewalAlarm }))}>
            <span><b>앱 갱신 알림</b><small>{expiry(expires)}까지</small></span><i aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  )
}

export function GymName({ store, onClose }: { store: Store; onClose: () => void }) {
  useScreen('gym')
  return <TextPage title="헬스장 이름" value={store.state.gym} check={(text) => checkName('gym', text, [])}
    onDone={(text) => { store.edit((s) => ({ ...s, gym: text.trim() })); onClose() }} onCancel={onClose} />
}
