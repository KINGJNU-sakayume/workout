import type { ComponentChildren } from 'preact'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { asksDistance, beforeDials, DIALS, dialText, dialValue, withDial } from '../domain/cardio.ts'
import type { PadKind } from '../domain/keypad.ts'
import { lastSets } from '../domain/numbers.ts'
import { clock, lastText, pastMemo, withObject } from '../domain/text.ts'
import { isTimed, unitOf, weightless, type RecordFile } from '../domain/types.ts'
import {
  addSet, awaitsDistance, beginNow, cancelTimer, canRemove, changeGoing, changeRest, changeTimer, completeSet, finishTimer, goTo, isFinished, isResting, missingField, needsWeight, nextSet, onward, pauseTimer, removeSet, resumeTimer, setDistance, setNumbers,
  skipRest, startTimer, uncheckSet, undoAdjustment,
  type Active, type ActiveExercise, type ActiveSet,
} from '../domain/workout.ts'
import { newId, type Store } from '../store.ts'
import type { WatchLink } from '../watch.ts'
import { CardioPanel, DistancePanel, GoingPanel, PadPanel, RestEditPanel, RestPanel, WorkPanel } from '../ui/Panels.tsx'
import { RowSwipe } from '../ui/swipe.ts'
import { Check, Down, Notice, useNow, useScreen } from '../ui/parts.tsx'
import { Memo } from './Memo.tsx'
import { Order } from './Order.tsx'

type Props = { store: Store; watch: WatchLink; now: () => Date; onEnd: (record: RecordFile | null) => void; opened?: 'order' | 'end' | 'memo' }

export function Workout({ store, watch, now, onEnd, opened }: Props) {
  const [sheet, setSheet] = useState<'order' | 'end' | 'memo' | null>(opened ?? null)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const a = store.active!
  // 쓰는 동안 워치에서 다음 운동으로 넘어가도 메모는 처음 연 운동에 붙는다.
  const [memoFor, setMemoFor] = useState(a.current)
  const id = a.exercises[a.current].exercise.id
  const close = () => setSheet(null)
  // 저장하지 못한 세트가 있으면 운동 화면으로 돌아가 알린다.
  const end = async () => {
    const record = await store.finishWorkout()
    if (record === 'unsaved') close()
    else onEnd(record)
  }
  if (sheet === 'memo') {
    const memoId = a.exercises[memoFor].exercise.id
    return <Memo store={store} watch={watch} now={now} index={memoFor} draft={drafts[memoId] ?? ''} onDraft={(text) => setDrafts({ ...drafts, [memoId]: text })} onClose={close} />
  }
  if (sheet) {
    return <Order a={a} now={now} confirming={sheet === 'end'} onConfirm={(yes) => setSheet(yes ? 'end' : 'order')} onEnd={() => void end()} onClose={close}
      onSelect={(index) => { store.updateActive(goTo(a, index)); close() }} />
  }
  return <Progress key={id} store={store} watch={watch} now={now} onOrder={() => setSheet('order')} onMemo={() => { setMemoFor(a.current); setSheet('memo') }} onEnd={() => void end()} />
}

const barClass = (a: Active, e: ActiveExercise, i: number) =>
  i === a.current && awaitsDistance(e) ? 'now' : isFinished(e) ? 'finished' : i === a.current ? 'now' : e.sets.some((s) => s.done) ? 'partial' : ''

function Progress({ store, watch, now, onOrder, onMemo, onEnd }: {
  store: Store; watch: WatchLink; now: () => Date; onOrder: () => void; onMemo: () => void; onEnd: () => void
}) {
  const [pastOpen, setPastOpen] = useState(false)
  /** 시작하기 전에 고치려고 고른 구간. */
  const [picked, setPicked] = useState<string>()
  const [editing, setEditing] = useState(false)
  const [distance, setTold] = useState<number | null>()
  const [restEdit, setRestEdit] = useState<string | null>(null)
  const [pad, setPad] = useState<{ setId: string; kind: PadKind } | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const time = useNow(now)
  const a = store.active!
  const e = a.exercises[a.current]
  const resting = isResting(a, time)
  const cardio = e.exercise.load === 'cardio'
  const going = a.timer && e.sets.some((s) => s.id === a.timer!.setId) ? a.timer : undefined
  const at = going ? e.sets.findIndex((s) => s.id === going.setId) : nextSet(e)
  // 구간이 여럿이면 시작하기 전에 줄을 눌러 고칠 구간을 고른다. 시작은 늘 첫 구간부터다.
  const choosing = cardio && !going && e.sets.length > 1 && at >= 0
  const chosen = choosing ? Math.max(at, e.sets.findIndex((s) => s.id === picked && !s.done)) : Math.max(at, 0)
  const update = (next: Active) => store.updateActive(next)
  /** 무게가 비어 있으면 마치지 않고 키패드를 연다. */
  const complete = (set: ActiveSet) => {
    if (isTimed(e.exercise.load)) {
      const missing = missingField(e, set)
      if (missing) return setPad({ setId: set.id, kind: missing })
      const at = now().getTime()
      update(!going ? startTimer(a, set.id, at) : at < going.startedAt ? beginNow(a, at) : finishTimer(a, at))
      return setPastOpen(false)
    }
    if (needsWeight(e, set)) return setPad({ setId: set.id, kind: 'weight' })
    update(completeSet(a, set.id, now().getTime()))
    setPastOpen(false)
  }

  const addOne = () => {
    const next = addSet(store.active!, a.current, newId)
    update(next)
    if (cardio) setPicked(next.exercises[a.current].sets.at(-1)!.id)
  }

  // 지금 또는 다음 세트가 늘 보이게 한다.
  useLayoutEffect(() => {
    list.current?.querySelector('.now, .next-up')?.scrollIntoView({ block: 'nearest' })
  }, [at, chosen, a.current, pastOpen, store.unsaved.size, a.adjustment, pad])

  // 더한 세트와, 또 더하는 버튼이 보이게 한다.
  const count = useRef(e.sets.length)
  useLayoutEffect(() => {
    if (e.sets.length > count.current) list.current?.scrollTo(0, list.current.scrollHeight)
    count.current = e.sets.length
  }, [e.sets.length])

  const last = lastSets(store.records, e.exercise.id, cardio ? a.kind ?? 'routine' : undefined)
  const past = pastMemo(store.records, e.exercise.id)
  const memo = a.memos.filter((m) => m.exerciseId === e.exercise.id).at(-1)
  // 마친 사이클을 다시 열어도 거리를 적을 수 있다.
  const everyDone = a.exercises.every(isFinished)
  const asking = cardio && asksDistance(e.exercise) && e.sets[0].done && (awaitsDistance(e) || !everyDone)
  const allDone = everyDone && !asking
  const told = { ...e.sets[0], distance: distance !== undefined ? distance : e.sets[0].distance ?? last?.[0].distance ?? null }
  const padSet = pad && e.sets.find((s) => s.id === pad.setId)
  const restIndex = resting && !going ? e.sets.findIndex((s) => s.id === restEdit && !s.done) : -1
  // 다 쉬었으면 지금 할 세트로 돌아간다.
  useEffect(() => { if (!resting) setRestEdit(null) }, [resting])
  // 고치는 중에 끝났으면 닫는다. 다시 시작하면 3초부터 보인다.
  useEffect(() => { if (!going) setEditing(false) }, [going === undefined])
  // 고치는 중에 다음 구간으로 넘어가면 닫는다. 앞 구간의 숫자를 다음 구간에 넣지 않게 한다.
  useEffect(() => {
    if (!cardio) return
    setEditing(false)
    setPad((open) => (open?.kind === 'distance' ? open : null))
  }, [going?.setId])
  const ready = going !== undefined && time < going.startedAt
  useScreen(padSet ? 'pad' : allDone ? 'done' : asking ? 'distance' : going ? (editing ? 'going-edit' : ready ? 'ready' : going.pausedAt !== undefined ? 'paused' : 'going') : restIndex >= 0 ? 'rest-edit' : resting ? 'rest' : 'work')
  // 마친 운동을 다시 열면 마지막 세트의 숫자를 고치고, 세트 완료로 하던 운동에 돌아간다.
  const index = at < 0 ? e.sets.length - 1 : at

  return (
    <div class="screen">
      <div class="body">
        <div class="top">
          <button aria-label={`${a.routineName} ${a.current + 1}/${a.exercises.length}, 운동 순서 열기`} onClick={onOrder}>
            {a.routineName} {a.current + 1}/{a.exercises.length} <Down />
          </button>
          <span class="num time">{clock(Math.max(0, Math.floor((time - Date.parse(a.startedAt)) / 1000)))}</span>
        </div>
        <div class="bars">{a.exercises.map((x, i) => <div key={x.exercise.id} class={barClass(a, x, i)} />)}</div>
        <h1>{e.exercise.name}</h1>
        <div class="about">
          <span>{(last || cardio || !weightless(e.exercise.load)) && lastText(last, e.exercise.load)}</span>
          {pastOpen ? <button class="text" onClick={() => setPastOpen(false)}>세트 보기</button>
            : <button class="text" onClick={onMemo}>메모</button>}
        </div>
        {pastOpen ? (
          <div class="past-open scroll">
            {past && <div class="mine"><b>{past.date} 내 메모</b>{past.text}</div>}
            {e.note && <div><b>클로드의 답</b>{e.note}</div>}
          </div>
        ) : <>
          {(e.note || past) && (
            <button class="past" onClick={() => setPastOpen(true)}>
              <b>{e.note ? '클로드' : '내 메모'}</b><span class="line">{e.note ?? past!.text}</span><Down />
            </button>
          )}
          <div class="rows scroll" ref={list}>
            {e.sets.map((set, i) => (
              <SetRow key={set.id} set={set} e={e} going={going !== undefined} paused={going?.pausedAt !== undefined} unsaved={store.unsaved.has(set.id)}
                state={set.done ? 'done' : choosing ? (i === chosen ? 'picked' : 'later') : i !== at ? 'later' : resting && !going ? 'next' : 'now'}
                onEdit={choosing ? () => setPicked(set.id) : resting && !going ? () => setRestEdit(set.id) : cardio && going && !ready && i === at ? () => setEditing(true) : undefined}
                onRemove={canRemove(a, set.id) ? { text: `${i + 1}${cardio ? '구간' : '세트'} 빼기`, run: () => update(removeSet(a, set.id)) } : undefined}
                // 유산소를 하는 중에는 동그라미도 숫자를 고친다. 잘못 눌러 끝나지 않게 `마치기`로만 마친다.
                onPress={() => (set.done ? update(uncheckSet(a, set.id)) : choosing ? setPicked(set.id) : cardio && going && !ready ? setEditing(true) : complete(set))} />
            ))}
            {(!cardio || (a.kind === 'run' && !going && at === 0)) && <button class="more" onClick={addOne}><Plus />한 {cardio ? '구간' : '세트'} 더</button>}
            {memo && <div class="memo-line line">메모: {memo.text}</div>}
          </div>
          <Alerts store={store} watch={watch} e={e} />
          <div class="gap" />
        </>}
      </div>
      {padSet ? (
        <PadPanel key={`${padSet.id} ${pad.kind}`} load={e.exercise.load} kind={pad.kind} value={pad.kind === 'distance' ? told.distance : pad.kind === 'weight' || pad.kind === 'reps' ? padSet[pad.kind] : dialValue(padSet, pad.kind)} onClose={() => setPad(null)}
          onConfirm={(value) => {
            if (pad.kind === 'distance') setTold(value)
            else update(changeGoing(a, padSet.id, pad.kind === 'weight' || pad.kind === 'reps' ? { weight: padSet.weight, reps: padSet.reps, [pad.kind]: value } : withDial(padSet, pad.kind, value), now().getTime()))
            setPad(null)
          }} />
      ) : allDone ? (
        <div class="panel ink"><h2>오늘 {withObject(a.routineName)} 모두 마쳤어요</h2><button class="primary" onClick={onEnd}>운동 종료</button></div>
      ) : asking ? (
        <DistancePanel exercise={e.exercise} numbers={told} onNumbers={(n) => setTold(n.distance ?? null)} onOpen={(kind) => setPad({ setId: told.id, kind })}
          onSkip={() => update(setDistance(a, told.id, e.sets[0].distance ?? null))} onConfirm={() => update(setDistance(a, told.id, told.distance))} />
      ) : going && !editing ? (
        <GoingPanel e={e} index={at} timer={going} now={time} onEdit={() => setEditing(true)} onChange={(s) => update(changeTimer(a, s, now().getTime()))} onFinish={() => complete(e.sets[at])} onBegin={() => update(beginNow(a, now().getTime()))} onCancel={() => update(cancelTimer(a, now().getTime()))}
          onPause={() => update(pauseTimer(a, now().getTime()))} onResume={() => update(resumeTimer(a, now().getTime()))} />
      ) : restIndex >= 0 ? (
        <RestEditPanel a={a} now={time} e={e} index={restIndex} onNumbers={(n) => update(setNumbers(a, e.sets[restIndex].id, n))}
          onOpen={(kind) => setPad({ setId: e.sets[restIndex].id, kind })} onClose={() => setRestEdit(null)} />
      ) : resting && !going ? (
        <RestPanel a={a} now={time} onChange={(s) => update(changeRest(a, s, now().getTime()))} onSkip={() => update(skipRest(a))} />
      ) : cardio ? (
        <CardioPanel e={e} index={chosen} editing={going !== undefined} blocked={a.timer !== undefined} onNumbers={(n) => update(changeGoing(a, e.sets[chosen].id, n, now().getTime()))}
          onOpen={(kind) => setPad({ setId: e.sets[chosen].id, kind })} onStart={() => complete(e.sets[at])}
          onClose={() => { setEditing(false); if (!going) update(onward(a)) }} />
      ) : (
        <WorkPanel e={e} index={index} reopened={at < 0} blocked={a.timer !== undefined} onNumbers={(n) => update(setNumbers(a, e.sets[index].id, n))}
          onOpen={(kind) => setPad({ setId: e.sets[index].id, kind })}
          onComplete={() => (at < 0 ? update(goTo(a, a.exercises.findIndex((x) => !isFinished(x)))) : complete(e.sets[at]))} />
      )}
    </div>
  )
}

const labels = { done: '완료', now: '지금', picked: '고치는 중', next: '다음', later: '예정' }
const classes = { done: 'done', now: 'now', picked: 'now', next: 'next-up', later: '' }

/** 쉬는 동안의 아직 안 한 세트와 하는 중인 유산소는 줄을 눌러 고친다(`onEdit`). 뺄 수 있는 줄은 왼쪽으로 민다(`onRemove`). */
function SetRow({ set, state, e, going, paused, unsaved, onPress, onEdit, onRemove }: {
  set: ActiveSet; state: keyof typeof labels; e: ActiveExercise; going: boolean; paused: boolean; unsaved: boolean; onPress: () => void; onEdit?: () => void; onRemove?: { text: string; run: () => void }
}) {
  const { load } = e.exercise
  const weighted = !weightless(load)
  const label = unsaved ? '저장 안 됨' : going && state === 'now' ? (paused ? '멈춤' : '하는 중') : labels[state]
  const row = (
    <div class={`row ${unsaved ? 'unsaved' : classes[state]} ${weighted ? '' : 'two'}`} onClick={state === 'done' ? onPress : onEdit}>
      <button class="check" aria-label={label} disabled={state === 'later' && !onEdit} onClick={(e) => { e.stopPropagation(); if (state === 'later') onEdit?.(); else onPress() }}>
        <i>{state === 'done' && <Check />}</i>
      </button>
      {weighted && <span class="num">{set.weight ?? '–'}<span class="kg"> kg</span></span>}
      {load === 'cardio' ? (
        <span class="all">{[...beforeDials(e.exercise), ...(set.distance ? ['distance' as const] : [])].map((dial) => (
          <span key={dial} class="num">{dialText(dial, dialValue(set, dial))}<span> {DIALS[dial].unit}</span></span>
        ))}</span>
      ) : <span class="num">{set.reps}<span> {unitOf(load)}</span></span>}
      <b>{label}</b>
    </div>
  )
  return onRemove ? <Removable {...onRemove}>{row}</Removable> : row
}

/** 왼쪽으로 밀면 뒤에 `빼기`가 보이고, 넘게 밀고 놓으면 빠진다. */
function Removable({ text, run, children }: { text: string; run: () => void; children: ComponentChildren }) {
  const [shift, setShift] = useState(0)
  const swipe = useRef(new RowSwipe()).current
  const slid = useRef(false)
  const end = (keep: boolean) => {
    const out = swipe.end()
    setShift(0)
    if (keep && out) run()
  }
  return (
    <div class="removable"
      onPointerDown={(e) => { slid.current = false; if (e.isPrimary) swipe.start(e.clientX, e.clientY) }}
      onPointerMove={(e) => {
        if (!e.isPrimary) return
        const next = swipe.move(e.clientX, e.clientY)
        if (!swipe.swiping) return
        if (!slid.current) e.currentTarget.setPointerCapture(e.pointerId)
        slid.current = true
        setShift(next)
      }}
      onPointerUp={(e) => { if (e.isPrimary) end(true) }} onPointerCancel={() => end(false)}
      // 밀고 놓은 것을 누른 것으로 보지 않는다.
      onClickCapture={(e) => { if (slid.current) { e.stopPropagation(); slid.current = false } }}>
      {shift < 0 && <div class="out" aria-hidden="true">빼기</div>}
      <div class={shift < 0 ? 'slide' : 'slide still'} style={{ transform: shift < 0 ? `translateX(${shift}px)` : undefined }}>{children}</div>
      <span class="spoken"><button onClick={run}>{text}</button></span>
    </div>
  )
}

/** 동그라미와 같은 자리에 온다. */
const Plus = () => <i><svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2v16M2 10h16" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" /></svg></i>

/** 한 번에 하나만 보여준다. 해야 할 일이 바뀐 것보다 먼저다. */
function Alerts({ store, watch, e }: { store: Store; watch: WatchLink; e: ActiveExercise }) {
  const [, redraw] = useState(0)
  useEffect(() => watch.subscribe(() => redraw((n) => n + 1)), [watch])
  const a = store.active!
  if (store.unsaved.size > 0) {
    const [first] = store.unsaved
    const number = a.exercises.map((x) => x.sets.findIndex((s) => s.id === first)).find((i) => i >= 0)! + 1
    return <Notice must button="다시 저장" onPress={() => void store.retry()}>
      {store.unsaved.size > 1 ? `세트 ${store.unsaved.size}개를 폰에 저장하지 못했어요.` : `${number}세트를 폰에 저장하지 못했어요. 앱을 닫지 마세요.`}
    </Notice>
  }
  if (watch.link === 'ended') {
    return <Notice must button="다시 시작" onPress={() => watch.restart()}>다른 운동이 시작돼 워치 기록이 끝났어요. 세트는 남아 있어요.</Notice>
  }
  if (a.adjustment?.exerciseId === e.exercise.id) {
    return <Notice button="되돌리기" onPress={() => store.updateActive(undoAdjustment(a))}>{a.adjustment.text}</Notice>
  }
  if (watch.link === 'lost') return <Notice>워치와 연결이 끊겼어요.{(store.state.restAlarm ?? true) && ' 다 쉬면 폰이 알려드려요.'}</Notice>
  return null
}
