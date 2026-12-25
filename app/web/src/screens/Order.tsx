import { isFinished, type Active, type ActiveExercise } from '../domain/workout.ts'
import { RestPill } from '../ui/Panels.tsx'
import { Check, useNow, useScreen } from '../ui/parts.tsx'

type Props = {
  a: Active; now: () => Date; confirming: boolean
  onSelect: (index: number) => void; onConfirm: (yes: boolean) => void; onEnd: () => void; onClose: () => void
}

export function Order({ a, now, confirming, onSelect, onConfirm, onEnd, onClose }: Props) {
  useScreen(confirming ? 'end' : 'order')
  const time = useNow(now)
  const sets = a.exercises.flatMap((e) => e.sets)
  // 끝내면 하고 있는 유산소도 한 시간만큼 저장한다. 3초를 세는 동안은 아직 한 것이 아니다.
  const doing = a.timer && time > a.timer.startedAt ? a.timer.setId : undefined
  const done = sets.filter((s) => s.done || s.id === doing).length
  return (
    <div class="screen order">
      <div class="body">
        <div class="bar"><button class="text" data-back onClick={onClose}>닫기</button><RestPill a={a} now={time} /></div>
        <h1>오늘 {a.routineName}</h1>
        <div class="rows scroll">
          {a.exercises.map((e, i) => <Row key={e.exercise.id} e={e} going={e.sets.some((s) => s.id === a.timer?.setId)} current={i === a.current} onPress={() => onSelect(i)} />)}
        </div>
        {!confirming && <button class="second quiet" onClick={() => onConfirm(true)}>운동 종료</button>}
      </div>
      {confirming && (
        <div class="panel ink">
          <h2>여기서 끝낼까요?</h2>
          <p>{done === 0 && a.memos.length === 0 ? '아직 체크한 세트가 없어요. 끝내면 오늘 기록은 남지 않아요.' : `${sets.length}세트 중 ${done}세트를 했어요.`}</p>
          <div class="pair">
            <button class="primary" onClick={() => onConfirm(false)}>계속하기</button>
            <button class="second dark" onClick={onEnd}>운동 종료</button>
          </div>
        </div>
      )}
    </div>
  )
}

function Row({ e, current, going, onPress }: { e: ActiveExercise; current: boolean; going: boolean; onPress: () => void }) {
  const done = e.sets.filter((s) => s.done).length
  const count = <span class="num">{done}/{e.sets.length}</span>
  const [look, state] = isFinished(e) ? ['done', '마침'] as const
    : current ? ['now', <>하는 중 {count}</>] as const
      : going ? ['partial', '하는 중'] as const
      : done > 0 ? ['partial', <>이어서 하기 {count}</>] as const
        : ['', `${e.sets.length}세트`] as const
  return (
    <button class={`row two ${look}`} onClick={onPress}>
      <span class="check"><i>{look === 'done' && <Check />}</i></span><span class="name">{e.exercise.name}</span><span class="state">{state}</span>
    </button>
  )
}
