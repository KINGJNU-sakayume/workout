import { clock, nextText } from '../domain/text.ts'
import type { Active, ActiveExercise } from '../domain/workout.ts'
import type { SetNumbers } from '../domain/types.ts'

function Value({ value, unit, onStep }: { value: number; unit: string; onStep: (by: 1 | -1) => void }) {
  const name = unit === 'kg' ? '무게' : '횟수'
  return (
    <div class="value">
      <div><span class="num">{value}</span> {unit}</div>
      <div class="steps">
        <button aria-label={`${name} 줄이기`} onClick={() => onStep(-1)}>−</button>
        <button aria-label={`${name} 늘리기`} onClick={() => onStep(1)}>+</button>
      </div>
    </div>
  )
}

export function WorkPanel({ e, index, onNumbers, onComplete }: {
  e: ActiveExercise; index: number; onNumbers: (n: SetNumbers) => void; onComplete: () => void
}) {
  const { weight, reps } = e.sets[index]
  const weighted = e.exercise.load !== 'bodyweight'
  return (
    <div class="panel work">
      <div class="head"><span>{index + 1}세트</span><span>끝나면 {e.rest}초 쉬기</span></div>
      <div class={weighted ? 'values' : 'values one'}>
        {weighted && <Value value={weight ?? 0} unit="kg" onStep={(by) => onNumbers({ weight: (weight ?? 0) + by * e.exercise.step, reps })} />}
        <Value value={reps} unit="회" onStep={(by) => onNumbers({ weight, reps: reps + by })} />
      </div>
      <button class="primary" onClick={onComplete}>세트 완료</button>
    </div>
  )
}

export function RestPanel({ a, now, onChange, onSkip }: { a: Active; now: number; onChange: (seconds: number) => void; onSkip: () => void }) {
  const left = (a.rest!.endsAt - now) / 1000
  return (
    <div class="panel rest">
      <div class="fill" style={{ width: `${Math.min(100, (left / a.rest!.total) * 100)}%` }} />
      <div class="head"><span>쉬는 시간</span></div>
      <div class="left num time">{clock(Math.ceil(left))}</div>
      <div class="then">{nextText(a)}</div>
      <div class="controls">
        <button onClick={() => onChange(-10)}>−10초</button>
        <button onClick={() => onChange(10)}>+10초</button>
        <button class="skip" onClick={onSkip}>건너뛰기</button>
      </div>
    </div>
  )
}

export function RestPill({ a, now }: { a: Active; now: number }) {
  if (!a.rest || a.rest.endsAt <= now) return null
  return <div class="pill">쉬는 시간 <span class="num time">{clock(Math.ceil((a.rest.endsAt - now) / 1000))}</span></div>
}
