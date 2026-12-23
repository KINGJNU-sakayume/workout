import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { typed, valueOf } from '../domain/keypad.ts'
import { clock, nextText } from '../domain/text.ts'
import { needsWeight, repStep, stepWeight, type Active, type ActiveExercise } from '../domain/workout.ts'
import { unitOf, weightless, type Load, type SetNumbers } from '../domain/types.ts'

export type PadKind = 'weight' | 'reps'
const nameOf = (kind: PadKind, load: Load) => (kind === 'weight' ? '무게' : load === 'time' ? '시간' : '횟수')
const unit = (kind: PadKind, load: Load) => (kind === 'weight' ? 'kg' : unitOf(load))

function Value({ kind, load, value, onOpen, onStep }: { kind: PadKind; load: Load; value: number | null; onOpen: () => void; onStep: (by: 1 | -1) => void }) {
  const name = nameOf(kind, load)
  return (
    <div class="value">
      <button aria-label={`${name} ${value === null ? '없음' : `${value}${unit(kind, load)}`}, 숫자로 쓰기`} onClick={onOpen}><span class="num">{value ?? '–'}</span> {unit(kind, load)}</button>
      <div class="steps">
        <button aria-label={`${name} 줄이기`} onClick={() => onStep(-1)}>−</button>
        <button aria-label={`${name} 늘리기`} onClick={() => onStep(1)}>+</button>
      </div>
    </div>
  )
}

export function WorkPanel({ e, index, onNumbers, onOpen, onComplete }: {
  e: ActiveExercise; index: number; onNumbers: (n: SetNumbers) => void; onOpen: (kind: PadKind) => void; onComplete: () => void
}) {
  const { weight, reps } = e.sets[index]
  const weighted = !weightless(e.exercise.load)
  return (
    <div class="panel work">
      <div class="head"><span>{index + 1}세트</span><span>끝나면 {e.rest}초 쉬기</span></div>
      <div class={weighted ? 'values' : 'values one'}>
        {weighted && <Value kind="weight" load={e.exercise.load} value={weight} onOpen={() => onOpen('weight')} onStep={(by) => onNumbers({ weight: stepWeight(weight, by, e.exercise.step), reps })} />}
        <Value kind="reps" load={e.exercise.load} value={reps} onOpen={() => onOpen('reps')} onStep={(by) => onNumbers({ weight, reps: reps + by * repStep(e.exercise.load) })} />
      </div>
      {needsWeight(e, e.sets[index]) ? <button class="primary" onClick={() => onOpen('weight')}>무게 정하기</button>
        : <button class="primary" onClick={onComplete}>세트 완료</button>}
    </div>
  )
}

/** 아이폰 숫자 키패드 바로 위의 패널. 바깥을 누르면 바꾸지 않고 닫는다. */
export function PadPanel({ kind, load, value, onConfirm, onClose }: {
  kind: PadKind; load: Load; value: number | null; onConfirm: (value: number) => void; onClose: () => void
}) {
  const [text, setText] = useState(value ? `${value}` : '')
  const field = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    const input = field.current!
    input.focus()
    input.setSelectionRange(input.value.length, input.value.length)
  }, [])
  const number = valueOf(text)
  return <>
    <div class="outside" onClick={onClose} />
    <form class="panel work pad" onSubmit={(e) => { e.preventDefault(); if (number !== null) onConfirm(number) }}>
      <label>
        <span class="num typing">
          <span aria-hidden="true">{text}</span>
          <input ref={field} aria-label={nameOf(kind, load)} inputMode={kind === 'weight' ? 'decimal' : 'numeric'} autocomplete="off" value={text}
            onInput={(e) => {
              const next = typed(text, e.currentTarget.value, kind)
              e.currentTarget.value = next
              setText(next)
            }} />
        </span> {unit(kind, load)}
      </label>
      <button disabled={number === null}>확인</button>
    </form>
  </>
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
