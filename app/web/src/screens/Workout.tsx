import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { lastSets } from '../domain/numbers.ts'
import { clock, lastText, pastMemo, withObject } from '../domain/text.ts'
import type { RecordFile } from '../domain/types.ts'
import {
  changeRest, completeSet, goTo, isFinished, isResting, needsWeight, nextSet, setNumbers, skipRest, uncheckSet, undoAdjustment,
  type Active, type ActiveExercise, type ActiveSet,
} from '../domain/workout.ts'
import type { Store } from '../store.ts'
import { PadPanel, RestPanel, WorkPanel, type PadKind } from '../ui/Panels.tsx'
import { Check, Down, Notice, useNow, useScreen } from '../ui/parts.tsx'
import { Memo } from './Memo.tsx'
import { Order } from './Order.tsx'

type Props = { store: Store; now: () => Date; onEnd: (record: RecordFile | null) => void; opened?: 'order' | 'end' | 'memo' }

export function Workout({ store, now, onEnd, opened }: Props) {
  const [sheet, setSheet] = useState<'order' | 'end' | 'memo' | null>(opened ?? null)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const a = store.active!
  const id = a.exercises[a.current].exercise.id
  const close = () => setSheet(null)
  // 저장하지 못한 세트가 있으면 운동 화면으로 돌아가 알린다.
  const end = async () => {
    const record = await store.finishWorkout()
    if (record === 'unsaved') close()
    else onEnd(record)
  }
  if (sheet === 'memo') {
    return <Memo store={store} now={now} draft={drafts[id] ?? ''} onDraft={(text) => setDrafts({ ...drafts, [id]: text })} onClose={close} />
  }
  if (sheet) {
    return <Order a={a} now={now} confirming={sheet === 'end'} onConfirm={(yes) => setSheet(yes ? 'end' : 'order')} onEnd={() => void end()} onClose={close}
      onSelect={(index) => { store.updateActive(goTo(a, index)); close() }} />
  }
  return <Progress key={id} store={store} now={now} onOrder={() => setSheet('order')} onMemo={() => setSheet('memo')} onEnd={() => void end()} />
}

const barClass = (a: Active, e: ActiveExercise, i: number) =>
  isFinished(e) ? 'finished' : i === a.current ? 'now' : e.sets.some((s) => s.done) ? 'partial' : ''

function Progress({ store, now, onOrder, onMemo, onEnd }: {
  store: Store; now: () => Date; onOrder: () => void; onMemo: () => void; onEnd: () => void
}) {
  const [pastOpen, setPastOpen] = useState(false)
  const [pad, setPad] = useState<{ setId: string; kind: PadKind } | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const time = useNow(now)
  const a = store.active!
  const e = a.exercises[a.current]
  const at = nextSet(e)
  const resting = isResting(a, time)
  const update = (next: Active) => store.updateActive(next)
  /** 무게가 비어 있으면 마치지 않고 키패드를 연다. */
  const complete = (set: ActiveSet) => {
    if (needsWeight(e, set)) return setPad({ setId: set.id, kind: 'weight' })
    update(completeSet(a, set.id, now().getTime()))
    setPastOpen(false)
  }

  // 지금 또는 다음 세트가 늘 보이게 한다.
  useLayoutEffect(() => {
    list.current?.querySelector('.now, .next-up')?.scrollIntoView({ block: 'nearest' })
  }, [at, a.current, pastOpen, store.unsaved.size, a.adjustment, pad])

  const last = lastSets(store.records, e.exercise.id)
  const past = pastMemo(store.records, e.exercise.id)
  const memo = a.memos.filter((m) => m.exerciseId === e.exercise.id).at(-1)
  const allDone = a.exercises.every(isFinished)
  const padSet = pad && e.sets.find((s) => s.id === pad.setId)
  useScreen(padSet ? 'pad' : allDone ? 'done' : resting ? 'rest' : 'work')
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
          <span>{(last || e.exercise.load !== 'bodyweight') && lastText(last)}</span>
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
              <SetRow key={set.id} set={set} weighted={e.exercise.load !== 'bodyweight'} unsaved={store.unsaved.has(set.id)}
                state={set.done ? 'done' : i !== at ? 'later' : resting ? 'next' : 'now'}
                onPress={() => (set.done ? update(uncheckSet(a, set.id)) : complete(set))} />
            ))}
            {memo && <div class="memo-line line">메모: {memo.text}</div>}
          </div>
          <Alerts store={store} e={e} />
          <div class="gap" />
        </>}
      </div>
      {padSet ? (
        <PadPanel key={`${padSet.id} ${pad.kind}`} kind={pad.kind} value={padSet[pad.kind]} onClose={() => setPad(null)}
          onConfirm={(value) => { update(setNumbers(a, padSet.id, { weight: padSet.weight, reps: padSet.reps, [pad.kind]: value })); setPad(null) }} />
      ) : allDone ? (
        <div class="panel ink"><h2>오늘 {withObject(a.routineName)} 모두 마쳤어요</h2><button class="primary" onClick={onEnd}>운동 종료</button></div>
      ) : resting ? (
        <RestPanel a={a} now={time} onChange={(s) => update(changeRest(a, s, now().getTime()))} onSkip={() => update(skipRest(a))} />
      ) : (
        <WorkPanel e={e} index={index} onNumbers={(n) => update(setNumbers(a, e.sets[index].id, n))}
          onOpen={(kind) => setPad({ setId: e.sets[index].id, kind })}
          onComplete={() => (at < 0 ? update(goTo(a, a.exercises.findIndex((x) => !isFinished(x)))) : complete(e.sets[at]))} />
      )}
    </div>
  )
}

const labels = { done: '완료', now: '지금', next: '다음', later: '예정' }
const classes = { done: 'done', now: 'now', next: 'next-up', later: '' }

function SetRow({ set, state, weighted, unsaved, onPress }: {
  set: ActiveSet; state: keyof typeof labels; weighted: boolean; unsaved: boolean; onPress: () => void
}) {
  const label = unsaved ? '저장 안 됨' : labels[state]
  return (
    <div class={`row ${unsaved ? 'unsaved' : classes[state]} ${weighted ? '' : 'two'}`} onClick={state === 'done' ? onPress : undefined}>
      <button class="check" aria-label={label} disabled={state === 'later'} onClick={(e) => { e.stopPropagation(); onPress() }}>
        <i>{state === 'done' && <Check />}</i>
      </button>
      {weighted && <span class="num">{set.weight ?? '–'}<span class="kg"> kg</span></span>}
      <span class="num">{set.reps}<span> 회</span></span>
      <b>{label}</b>
    </div>
  )
}

/** 한 번에 하나만 보여준다. 해야 할 일이 바뀐 것보다 먼저다. */
function Alerts({ store, e }: { store: Store; e: ActiveExercise }) {
  const a = store.active!
  if (store.unsaved.size > 0) {
    const [first] = store.unsaved
    const number = a.exercises.map((x) => x.sets.findIndex((s) => s.id === first)).find((i) => i >= 0)! + 1
    return <Notice must button="다시 저장" onPress={() => void store.retry()}>
      {store.unsaved.size > 1 ? `세트 ${store.unsaved.size}개를 폰에 저장하지 못했어요.` : `${number}세트를 폰에 저장하지 못했어요. 앱을 닫지 마세요.`}
    </Notice>
  }
  if (a.adjustment?.exerciseId === e.exercise.id) {
    return <Notice button="되돌리기" onPress={() => store.updateActive(undoAdjustment(a))}>{a.adjustment.text}</Notice>
  }
  return null
}
