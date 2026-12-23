import type { ComponentChildren } from 'preact'
import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { CARDIO_PART } from '../domain/cardio.ts'
import { changeStep, firstPart, PARTS, putExercise, SHELVES } from '../domain/edit.ts'
import { checkLink, checkName, shortLink } from '../domain/names.ts'
import { weightless, type AppState, type Exercise, type Load } from '../domain/types.ts'
import { newId, type Store } from '../store.ts'
import { Field, Fold, Head, Hint, Next, TextPage, Title } from '../ui/pages.tsx'
import { Back, Check, useScreen } from '../ui/parts.tsx'

const LOADS: [Load, string][] = [['weight', '드는 무게'], ['assist', '도와주는 무게'], ['bodyweight', '맨몸'], ['time', '시간']]

/** 왼쪽에 부위, 오른쪽에 그 부위의 운동. */
function Shelf({ state, part, onPart, made, onNew, children }: {
  state: AppState; part: string; onPart: (part: string) => void; made?: string; onNew: () => void; children: (e: Exercise) => ComponentChildren
}) {
  const list = useRef<HTMLDivElement>(null)
  // 방금 만든 운동은 맨 끝에 있다.
  useLayoutEffect(() => { list.current!.scrollTop = made ? list.current!.scrollHeight : 0 }, [part, made])
  return (
    <div class="shelf">
      <nav aria-label="부위">{SHELVES.map((p) => <button key={p} aria-current={p === part ? 'true' : undefined} onClick={() => onPart(p)}>{p}</button>)}</nav>
      <div ref={list} class="scroll">
        {state.exercises.filter((e) => e.part === part).map(children)}
        {part !== CARDIO_PART && <button class="new" onClick={onNew}>새 운동 만들기</button>}
      </div>
    </div>
  )
}

export function ExercisePicker({ store, have, onAdd, onCancel }: { store: Store; have: string[]; onAdd: (ids: string[]) => void; onCancel: () => void }) {
  const { state } = store
  const [part, setPart] = useState(() => firstPart(state, have))
  const [chosen, setChosen] = useState<string[]>([])
  const [making, setMaking] = useState(false)
  const [made, setMade] = useState<string>()
  useScreen(making ? 'picker-new' : 'picker')
  if (making) {
    return <ExerciseNew store={store} part={part} onCancel={() => setMaking(false)}
      onMade={(e) => { setPart(e.part); setChosen([...chosen, e.id]); setMade(e.id); setMaking(false) }} />
  }
  return (
    <div class="screen">
      <div class="body">
        <Head onCancel={onCancel} title="운동 추가" />
        <Shelf state={state} part={part} onPart={(p) => { setPart(p); setMade(undefined) }} made={made} onNew={() => setMaking(true)}>
          {(e) => {
            if (have.includes(e.id)) return <button key={e.id} class="had" disabled><span>{e.name}</span><small>있음</small></button>
            const on = chosen.includes(e.id)
            return <button key={e.id} aria-pressed={on} onClick={() => setChosen(on ? chosen.filter((id) => id !== e.id) : [...chosen, e.id])}><span>{e.name}</span>{on && <Check />}</button>
          }}
        </Shelf>
        <button class="wide last" disabled={chosen.length === 0} onClick={() => onAdd(chosen)}>{chosen.length}개 추가</button>
      </div>
    </div>
  )
}

export function Exercises({ store, onClose }: { store: Store; onClose: () => void }) {
  const { state } = store
  const [part, setPart] = useState(PARTS[0])
  const [opened, setOpened] = useState<string>()
  const [making, setMaking] = useState(false)
  const [made, setMade] = useState<string>()
  useScreen(making ? 'exercises-new' : opened ? 'exercises-edit' : 'exercises')
  if (making) {
    return <ExerciseNew store={store} part={part} onCancel={() => setMaking(false)} onMade={(e) => { setPart(e.part); setMade(e.id); setMaking(false) }} />
  }
  const exercise = state.exercises.find((e) => e.id === opened)
  if (exercise) return <ExerciseEdit store={store} exercise={exercise} onClose={() => setOpened(undefined)} />
  return (
    <div class="screen">
      <div class="body">
        <Back onPress={onClose}>설정</Back>
        <Title>운동 목록</Title>
        <Shelf state={state} part={part} onPart={(p) => { setPart(p); setMade(undefined) }} made={made} onNew={() => setMaking(true)}>
          {(e) => <button key={e.id} onClick={() => setOpened(e.id)}><span>{e.name}</span></button>}
        </Shelf>
      </div>
    </div>
  )
}

const LinkPage = ({ exercise, onDone, onCancel }: { exercise: Exercise; onDone: (video: string | undefined) => void; onCancel: () => void }) => (
  <TextPage title="영상 링크" value={shortLink(exercise.video ?? '')} note="비워 두면 영상 버튼이 숨겨져요" link check={checkLink}
    onDone={(text) => onDone(checkLink(text).link)} onCancel={onCancel} />
)

/** 부위, 무게 종류, 무게 간격, 영상 링크. 새로 만들 때와 고칠 때 같다. */
function Details({ exercise, onChange, onLink }: { exercise: Exercise; onChange: (to: Partial<Exercise>) => void; onLink: () => void }) {
  const [open, setOpen] = useState<'part' | 'load'>()
  const row = <T extends string>(id: 'part' | 'load', name: string, value: T, options: (readonly [T, string])[], choose: (value: T) => void) => <>
    <button type="button" class="detail" aria-expanded={open === id} onClick={() => setOpen(open === id ? undefined : id)}>
      <b>{name}</b><span>{options.find(([v]) => v === value)?.[1] ?? value}<Fold open={open === id} /></span>
    </button>
    {open === id && options.filter(([v]) => v !== value).map(([v, text]) => (
      <button key={v} type="button" class="pick right" onClick={() => { setOpen(undefined); choose(v) }}>{text}</button>
    ))}
  </>
  const cardio = exercise.load === 'cardio'
  return <>
    {!cardio && row('part', '부위', exercise.part, PARTS.map((p) => [p, p] as const), (part) => onChange({ part }))}
    {!cardio && row('load', '무게 종류', exercise.load, LOADS, (load) => onChange({ load }))}
    {!weightless(exercise.load) && (
      <div class="detail step">
        <b>무게 간격</b>
        <span>
          <span class="num">{exercise.step} <small>kg</small></span>
          <button type="button" aria-label="간격 줄이기" onClick={() => onChange({ step: changeStep(exercise.step, -1) })}>−</button>
          <button type="button" aria-label="간격 늘리기" onClick={() => onChange({ step: changeStep(exercise.step, 1) })}>+</button>
        </span>
      </div>
    )}
    <button type="button" class="detail" onClick={onLink}><span class="two"><b>영상 링크</b><small>{exercise.video ? shortLink(exercise.video) : '없음'}</small></span><Next /></button>
  </>
}

function ExerciseNew({ store, part, onMade, onCancel }: { store: Store; part: string; onMade: (e: Exercise) => void; onCancel: () => void }) {
  const [draft, setDraft] = useState<Exercise>(() => ({ id: newId(), name: '', part, load: 'weight', step: 5 }))
  const [linking, setLinking] = useState(false)
  const [typing, setTyping] = useState(true)
  const visited = useRef(false)
  useScreen(linking ? 'exercise-new-link' : 'exercise-new')
  const change = (to: Partial<Exercise>) => setDraft((e) => ({ ...e, ...to }))
  if (linking) return <LinkPage exercise={draft} onDone={(video) => { change({ video }); setLinking(false) }} onCancel={() => setLinking(false)} />
  const { ok, message } = checkName('exercise', draft.name, store.state.exercises.map((e) => e.name))
  return (
    <div class="screen">
      <form class="body" noValidate onSubmit={(e) => {
        e.preventDefault()
        if (!ok) return
        const made = { ...draft, name: draft.name.trim() }
        store.edit((s) => putExercise(s, made))
        onMade(made)
      }}>
        <Head onCancel={onCancel} title="새 운동" />
        <div class="space near" />
        <Field label="운동 이름" placeholder="이름" value={draft.name} onInput={(name) => change({ name })} focus={!visited.current} onFocus={setTyping} />
        {message && <Hint message={message} />}
        <div class="scroll grow lines details" onClick={() => (document.activeElement as HTMLElement | null)?.blur()}>
          <Details exercise={draft} onChange={change} onLink={() => { visited.current = true; setLinking(true) }} />
        </div>
        <button class={typing ? 'wide last raised' : 'wide last'} disabled={!ok}>만들기</button>
      </form>
    </div>
  )
}

function ExerciseEdit({ store, exercise, onClose }: { store: Store; exercise: Exercise; onClose: () => void }) {
  const [writing, setWriting] = useState<'name' | 'link'>()
  useScreen(writing ? `exercise-${writing}` : 'exercise-edit')
  const change = (to: Partial<Exercise>) => { store.edit((s) => putExercise(s, { ...exercise, ...to })); setWriting(undefined) }
  if (writing === 'link') return <LinkPage exercise={exercise} onDone={(video) => change({ video })} onCancel={() => setWriting(undefined)} />
  if (writing === 'name') {
    const others = store.state.exercises.filter((e) => e !== exercise).map((e) => e.name)
    return <TextPage title="운동 이름" value={exercise.name} check={(text) => checkName('exercise', text, others)}
      onDone={(name) => change({ name: name.trim() })} onCancel={() => setWriting(undefined)} />
  }
  return (
    <div class="screen">
      <div class="body">
        <Back onPress={onClose}>운동 목록</Back>
        <div class="scroll grow lines">
          <Title action="이름 바꾸기" onAction={() => setWriting('name')}>{exercise.name}</Title>
          <Details exercise={exercise} onChange={change} onLink={() => setWriting('link')} />
        </div>
      </div>
    </div>
  )
}
