import { useEffect, useState } from 'preact/hooks'
import { checkName } from '../domain/names.ts'
import type { HubLink } from '../hub.ts'
import type { Native } from '../native.ts'
import type { Store } from '../store.ts'
import { Line, TextPage, Title } from '../ui/pages.tsx'
import { useScreen } from '../ui/parts.tsx'
import { localDate } from '../domain/workout.ts'

/** 12월 30일 19:08 */
const expiry = (at: number) => {
  const d = new Date(at)
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`
}

/** 오늘 21:40, 12월 30일 19:08 */
const sentAt = (at: number, today: string) => (localDate(new Date(at)) === today ? `오늘 ${expiry(at).split(' ').at(-1)}` : expiry(at))

function LifeHub({ store, hub }: { store: Store; hub: HubLink }) {
  const [, redraw] = useState(0)
  useEffect(() => hub.subscribe(() => redraw((n) => n + 1)), [hub])
  const { sent, unsent, busy } = hub
  // 처음 보내기를 마칠 때까지는 연결하기 전 모습으로 둔다.
  if (!hub.connected || (!sent && !hub.failed)) return (
    <div class="hub off">
      <b>Life Hub 연결 안 됨</b>
      <p>연결하면 클로드가 계획을 보내고 기록과 메모를 읽을 수 있어요.</p>
      <button class="second" disabled={busy} onClick={() => void hub.connect()}>Life Hub 연결</button>
    </div>
  )
  return (
    <div class="hub">
      <b>Life Hub 연결됨</b>
      <p>{hub.failed || !sent ? `${unsent > 0 ? `기록 ${unsent}개를` : '기록을'} 못 보냈어요. 앱을 열 때 다시 보내요.` : `${sentAt(sent.at, store.today)}에 기록을 보냈어요. 못 보낸 기록은 없어요.`}</p>
      <div>
        <button class="second" disabled={busy} onClick={() => void hub.send()}>지금 보내기</button>
        <button class="second plain" disabled={busy} onClick={() => void hub.disconnect()}>연결 끊기</button>
      </div>
    </div>
  )
}

export function Settings({ store, hub, native, expires, onExercises, onGym }: { store: Store; hub: HubLink; native: Native; /** 앱이 만료되는 시각. 읽을 수 없으면 null이다. */ expires: number | null; onExercises: () => void; onGym: () => void }) {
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
        <LifeHub store={store} hub={hub} />
      </div>
    </div>
  )
}

export function GymName({ store, onClose }: { store: Store; onClose: () => void }) {
  useScreen('gym')
  return <TextPage title="헬스장 이름" value={store.state.gym} check={(text) => checkName('gym', text, [])}
    onDone={(text) => { store.edit((s) => ({ ...s, gym: text.trim() })); onClose() }} onCancel={onClose} />
}
