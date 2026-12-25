import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { beforeDials, beforeFields, DIALS, dialText, dialValue, stepDial, type Dial } from '../domain/cardio.ts'
import { isWhole, typed, valueOf, type PadKind } from '../domain/keypad.ts'
import { clock, leftClock, nextText } from '../domain/text.ts'
import { missingField, needsWeight, repStep, stepWeight, type Active, type ActiveExercise, type Timer } from '../domain/workout.ts'
import { unitOf, weightless, type Exercise, type Load, type SetNumbers } from '../domain/types.ts'

const nameOf = (kind: PadKind, load: Load) => (kind === 'weight' ? '무게' : kind !== 'reps' ? DIALS[kind].name : load === 'time' ? '시간' : '횟수')
const unit = (kind: PadKind, load: Load) => (kind === 'weight' ? 'kg' : kind !== 'reps' ? DIALS[kind].unit : unitOf(load))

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

type Editing = { e: ActiveExercise; index: number; onNumbers: (n: SetNumbers) => void; onOpen: (kind: PadKind) => void }

function Values({ e, index, onNumbers, onOpen }: Editing) {
  const { weight, reps } = e.sets[index]
  const weighted = !weightless(e.exercise.load)
  return (
    <div class={weighted ? 'values' : 'values one'}>
      {weighted && <Value kind="weight" load={e.exercise.load} value={weight} onOpen={() => onOpen('weight')} onStep={(by) => onNumbers({ weight: stepWeight(weight, by, e.exercise.step), reps })} />}
      <Value kind="reps" load={e.exercise.load} value={reps} onOpen={() => onOpen('reps')} onStep={(by) => onNumbers({ weight, reps: reps + by * repStep(e.exercise.load) })} />
    </div>
  )
}

/** 버티는 운동이면 `세트 완료` 대신 `시작`이다. 마친 운동을 다시 연 것(`reopened`)은 재지 않고 돌아간다. */
export function WorkPanel({ reopened, blocked, onComplete, ...editing }: Editing & { reopened: boolean; blocked: boolean; onComplete: () => void }) {
  const { e, index, onOpen } = editing
  const hold = e.exercise.load === 'time' && !reopened
  return (
    <div class="panel work">
      <div class="head"><span>{index + 1}세트</span><span>끝나면 {e.rest}초 쉬기</span></div>
      <Values {...editing} />
      {needsWeight(e, e.sets[index]) ? <button class="primary" onClick={() => onOpen('weight')}>무게 정하기</button>
        : <button class="primary" disabled={hold && blocked} onClick={onComplete}>{hold ? '시작' : '세트 완료'}</button>}
    </div>
  )
}

/** 쉬는 동안 세트 줄을 눌러 그 세트의 숫자를 고친다. 쉬는 시간은 그대로 흐른다. */
export function RestEditPanel({ a, now, onClose, ...editing }: Editing & { a: Active; now: number; onClose: () => void }) {
  const { e, index, onNumbers, onOpen } = editing
  return (
    <div class="panel rest">
      <RestFill a={a} now={now} />
      <div class="head"><span>{index + 1}세트</span><span>쉬는 시간 <span class="num time">{clock(Math.ceil((a.rest!.endsAt - now) / 1000))}</span></span></div>
      {e.exercise.load === 'cardio' ? <Dials exercise={e.exercise} numbers={e.sets[index]} dials={beforeDials(e.exercise)} onNumbers={onNumbers} onOpen={onOpen} />
        : <Values {...editing} />}
      <button class="primary" onClick={onClose}>확인</button>
    </div>
  )
}

const RestFill = ({ a, now }: { a: Active; now: number }) => (
  <div class="fill" style={{ width: `${Math.min(100, ((a.rest!.endsAt - now) / 1000 / a.rest!.total) * 100)}%` }} />
)

/** 아이폰 숫자 키패드 바로 위의 패널. 바깥을 누르면 바꾸지 않고 닫는다. */
export function PadPanel({ kind, load, value, onConfirm, onClose }: {
  kind: PadKind; load: Load; value: number | null; onConfirm: (value: number) => void; onClose: () => void
}) {
  const [text, setText] = useState(value || (value === 0 && kind === 'incline') ? `${value}` : '')
  const field = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    const input = field.current!
    input.focus()
    input.setSelectionRange(input.value.length, input.value.length)
  }, [])
  const number = valueOf(text, kind)
  return <>
    <div class="outside" onClick={onClose} />
    <form class="panel work pad" onSubmit={(e) => { e.preventDefault(); if (number !== null) onConfirm(number) }}>
      <label>
        <span class="num typing">
          <span aria-hidden="true">{text}</span>
          <input ref={field} aria-label={nameOf(kind, load)} inputMode={isWhole(kind) ? 'numeric' : 'decimal'} autocomplete="off" value={text}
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
      <RestFill a={a} now={now} />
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

/** 값의 이름, 숫자, −와 +. 셋이면 한 줄에 들어가게 작아진다. */
function Dials({ exercise, numbers, dials, onNumbers, onOpen }: {
  exercise: Exercise; numbers: SetNumbers; dials: Dial[]; onNumbers: (n: SetNumbers) => void; onOpen: (kind: Dial) => void
}) {
  return (
    <div class={`dials ${['one', 'two', 'three'][dials.length - 1]}`}>
      {dials.map((dial) => {
        const { name, unit } = DIALS[dial]
        const value = dialValue(numbers, dial)
        return (
          <div key={dial}>
            <div class="name">{name}</div>
            <button class="dial" aria-label={`${name} ${value === null ? '없음' : `${dialText(dial, value)}${unit}`}, 숫자로 쓰기`} onClick={() => onOpen(dial)}>
              <span class="num">{dialText(dial, value)}</span><span class="unit"> {unit}</span>
            </button>
            <div class="steps">
              <button aria-label={`${name} 줄이기`} onClick={() => onNumbers(stepDial(exercise, numbers, dial, -1))}>−</button>
              <button aria-label={`${name} 늘리기`} onClick={() => onNumbers(stepDial(exercise, numbers, dial, 1))}>+</button>
            </div>
          </div>
        )
      })}
    </div>
  )
}

/** 유산소를 시작하기 전. 하는 중에 고칠 때(`editing`)와 마친 것을 다시 열면 `확인`으로 돌아간다. */
export function CardioPanel({ e, index, editing, blocked, onNumbers, onOpen, onStart, onClose }: {
  e: ActiveExercise; /** 고치는 구간. 하나뿐이면 0이다. */ index: number; editing?: boolean; blocked: boolean
  onNumbers: (n: SetNumbers) => void; onOpen: (kind: Dial) => void; onStart: () => void; onClose: () => void
}) {
  const set = e.sets[index]
  const missing = missingField(e, set)
  return (
    <div class="panel work">
      {e.sets.length > 1 && <div class="head"><span>{index + 1}구간{set.name && ` ${set.name}`}</span><span>모두 {Math.round(e.sets.reduce((sum, s) => sum + s.reps, 0) / 60)}분</span></div>}
      <Dials exercise={e.exercise} numbers={set} dials={beforeDials(e.exercise)} onNumbers={onNumbers} onOpen={onOpen} />
      {editing || set.done ? <button class="primary" onClick={onClose}>확인</button>
        : missing ? <button class="primary" onClick={() => onOpen(missing)}>{DIALS[missing].name} 정하기</button>
          : <button class="primary" disabled={blocked} onClick={onStart}>시작</button>}
    </div>
  )
}

export function GoingPanel({ e, index, timer, now, onEdit, onChange, onFinish, onBegin, onCancel, onPause, onResume }: {
  e: ActiveExercise; index: number; timer: Timer; now: number; onEdit: () => void; onChange: (seconds: number) => void; onFinish: () => void; onBegin: () => void; onCancel: () => void; onPause: () => void; onResume: () => void
}) {
  // 유산소의 3초. `취소` 말고 어디를 눌러도 바로 시작한다.
  if (now < timer.startedAt) {
    return (
      <div class="panel work going" onClick={onBegin}>
        <div class="head"><span>준비</span><span class="spoken"><button>바로 시작</button></span></div>
        <div>
          <div class="left num time">{Math.ceil((timer.startedAt - now) / 1000)}</div>
          <div class="then">곧 {Math.round((timer.endsAt - timer.startedAt) / 60_000)}분 시작</div>
        </div>
        <div class="controls single"><button onClick={(e) => { e.stopPropagation(); onCancel() }}>취소</button></div>
      </div>
    )
  }
  const paused = timer.pausedAt !== undefined
  const cardio = e.exercise.load === 'cardio'
  const left = Math.max(0, timer.endsAt - (timer.pausedAt ?? now))
  const fields = beforeFields(e.exercise)
  const set = e.sets[index]
  const following = cardio ? e.sets[index + 1] : undefined
  const values = (s: SetNumbers) => fields.map((f) => dialText(f, dialValue(s, f)) + DIALS[f].unit).join(', ')
  const about = paused && set.name ? `${set.name} ${values(set)}` : [
    ...fields.map((f) => `${DIALS[f].name} ${dialText(f, dialValue(set, f))}${DIALS[f].unit}`),
    ...(following && !paused ? [['다음', following.name, values(following)].filter(Boolean).join(' ')] : []),
  ].join(', ')
  const [step, unit] = e.exercise.load === 'time' ? [10, '10초'] : [60, '1분']
  return (
    <div class="panel work going">
      <div class="spent" style={{ width: `${100 - Math.min(100, (left / (timer.endsAt - timer.startedAt)) * 100)}%` }} />
      <div class="head"><span>{paused ? '멈춤' : set.name ? `${set.name}, 남은 시간` : '남은 시간'}</span>{fields.length > 0 && <button onClick={onEdit}>고치기</button>}</div>
      <div>
        <div class={`left num time ${paused ? 'paused' : ''}`}>{leftClock(Math.ceil(left / 1000))}</div>
        {cardio && <div class="then">{about}</div>}
      </div>
      {paused ? (
        <div class="controls held">
          <button onClick={onFinish}>마치기</button>
          <button class="skip" onClick={onResume}>계속</button>
        </div>
      ) : (
        <div class={`controls ${cardio ? 'four' : ''}`}>
          <button onClick={() => onChange(-step)}>−{unit}</button>
          <button onClick={() => onChange(step)}>+{unit}</button>
          {cardio && <button onClick={onPause}>멈춤</button>}
          <button class="skip" onClick={onFinish}>마치기</button>
        </div>
      )}
    </div>
  )
}

/** 끝난 뒤에 묻는 거리. 완료는 이미 저장돼 있다. */
export function DistancePanel({ exercise, numbers, onNumbers, onOpen, onSkip, onConfirm }: {
  exercise: Exercise; numbers: SetNumbers; onNumbers: (n: SetNumbers) => void; onOpen: (kind: Dial) => void; onSkip: () => void; onConfirm: () => void
}) {
  return (
    <div class="panel work">
      <Dials exercise={exercise} numbers={numbers} dials={['distance']} onNumbers={onNumbers} onOpen={onOpen} />
      <div class="answer">
        <button class="skip" onClick={onSkip}>건너뛰기</button>
        <button class="primary" disabled={!numbers.distance} onClick={onConfirm}>확인</button>
      </div>
    </div>
  )
}

export function RestPill({ a, now }: { a: Active; now: number }) {
  if (!a.rest || a.rest.endsAt <= now) return null
  return <div class="pill">쉬는 시간 <span class="num time">{clock(Math.ceil((a.rest.endsAt - now) / 1000))}</span></div>
}
