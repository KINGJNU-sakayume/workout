import { Fragment } from 'preact'
import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { addSlot, moveSlot, passRests, removeSlot, type DayPlan } from '../../../../packages/schedule/src/schedule.ts'
import { beforeDials, CARDIO_PART, DIALS, dialText, dialValue, stepDial } from '../domain/cardio.ts'
import {
  addExercises, addRoutine, DAYS, moveItem, orderText, removeItem, removeRoutine, renameRoutine, restoreItem, setItem, setWeekday,
} from '../domain/edit.ts'
import { checkName } from '../domain/names.ts'
import { describe } from '../domain/numbers.ts'
import { runText, soloText } from '../domain/preset.ts'
import { withObject } from '../domain/text.ts'
import { planName, same } from '../domain/today.ts'
import { unitOf, weightless, type AppState, type Exercise, type RoutineItem } from '../domain/types.ts'
import { repStep, stepWeight } from '../domain/workout.ts'
import { newId, type Store } from '../store.ts'
import { Fold, Line, Sheet, StepRow, TextPage, Title } from '../ui/pages.tsx'
import { Back, Notice, useScreen } from '../ui/parts.tsx'
import { SortList } from '../ui/SortList.tsx'
import { ExercisePicker } from './Exercises.tsx'

const RUN: DayPlan = { kind: 'run' }
const REST: DayPlan = { kind: 'rest' }
/** 루틴 전부, 러닝, 휴식. */
const plans = (state: AppState): DayPlan[] => [...state.routines.map((r): DayPlan => ({ kind: 'routine', routineId: r.id })), RUN, REST]
const ORDERS = [['cycle', '순서대로'], ['weekly', '요일마다']] as const

export function Routines({ store, onOrder, onRoutine, onNew, onRun, onSolo }: {
  store: Store; onOrder: () => void; onRoutine: (id: string) => void; onNew: () => void; onRun: () => void; onSolo: () => void
}) {
  useScreen('routines')
  const { state } = store
  return (
    <div class="body tab-page">
      <Title>루틴</Title>
      <div class="scroll grow lines">
        <Line name={orderText(state) || '순서에 추가'} small={ORDERS.find(([mode]) => mode === state.schedule.mode)![1]} tall onPress={onOrder} />
        <div class="split" />
        {state.routines.map((r) => <Line key={r.id} name={r.name} small={`운동 ${r.items.length}개`} onPress={() => onRoutine(r.id)} />)}
        <button class="add" onClick={onNew}>새 루틴 만들기</button>
        <div class="split" />
        <Line name={planName(state, RUN)} small={runText(state)} onPress={onRun} />
        <Line name={CARDIO_PART} small={soloText(state)} onPress={onSolo} />
      </div>
    </div>
  )
}

export function Cycle({ store, onClose }: { store: Store; onClose: () => void }) {
  useScreen('cycle')
  // 지나간 휴식을 넘긴 뒤에 고쳐야 차례가 휴식을 따라 움직이지 않는다.
  const state = { ...store.state, schedule: passRests(store.state.schedule, store.today) }
  const { schedule } = state
  const change = (next: AppState['schedule']) => store.edit((s) => ({ ...s, schedule: next }))
  return (
    <div class="screen">
      <div class="body">
        <Back onPress={onClose}>루틴</Back>
        <div class="scroll grow lines">
          <Title>루틴 순서</Title>
          <div class="modes" role="tablist">
            {ORDERS.map(([mode, name]) => (
              <button key={mode} role="tab" aria-selected={schedule.mode === mode} onClick={() => { if (schedule.mode !== mode) change({ ...schedule, mode }) }}>{name}</button>
            ))}
          </div>
          {schedule.mode === 'cycle' ? <InOrder state={state} onChange={change} /> : <ByDay state={state} onPick={(day, plan) => store.edit((s) => setWeekday(s, day, plan))} />}
        </div>
      </div>
    </div>
  )
}

function InOrder({ state, onChange }: { state: AppState; onChange: (next: AppState['schedule']) => void }) {
  const { schedule } = state
  const [open, setOpen] = useState(false)
  const list = useRef<HTMLDivElement>(null)
  // 목록의 끝이 보이게 올리되, 누른 줄은 화면 안에 남긴다.
  useLayoutEffect(() => {
    if (!open) return
    const box = list.current!
    const scroller = box.closest('.scroll')!
    const view = scroller.getBoundingClientRect()
    const { top, bottom } = box.getBoundingClientRect()
    const by = Math.min(bottom + 16 - view.bottom, top - view.top)
    if (by > 0) scroller.scrollBy({ top: by, behavior: 'smooth' })
  }, [open])
  return <>
    <SortList items={schedule.slots.map((s) => ({ id: s.id, name: planName(state, s.activity) }))} canRemove={schedule.slots.length > 1}
      onRemove={(id) => onChange(removeSlot(schedule, id))} onMove={(id, to) => onChange(moveSlot(schedule, id, to))} />
    {open && <div class="outside" onClick={() => setOpen(false)} />}
    <div ref={list} class={open ? 'unfold front' : 'unfold'}>
      <button class="add" aria-expanded={open} onClick={() => setOpen(!open)}>순서에 추가{open && <Fold open />}</button>
      {open && plans(state).map((activity) => (
        <button key={planName(state, activity)} class="pick" onClick={() => { setOpen(false); onChange(addSlot(schedule, { id: newId(), activity })) }}>{planName(state, activity)}</button>
      ))}
    </div>
  </>
}

function ByDay({ state, onPick }: { state: AppState; onPick: (day: number, plan: DayPlan) => void }) {
  const [open, setOpen] = useState<number>()
  return <>
    {state.schedule.weekly.map((plan, day) => <Fragment key={day}>
      <button class="weekday" aria-expanded={open === day} onClick={() => setOpen(open === day ? undefined : day)}>
        <span>{DAYS[day]}</span><b class={plan.kind === 'rest' ? 'off' : undefined}>{planName(state, plan)}</b><Fold open={open === day} />
      </button>
      {open === day && plans(state).filter((p) => !same(p, plan)).map((p) => (
        <button key={planName(state, p)} class="pick inset" onClick={() => { setOpen(undefined); onPick(day, p) }}>{planName(state, p)}</button>
      ))}
    </Fragment>)}
  </>
}

const numbersOf = (exercise: Exercise, { sets, rest, ...numbers }: RoutineItem) => describe({ exercise, sets: Array(sets).fill(numbers), rest }).replace(' kg', 'kg')

type Removed = { item: RoutineItem; index: number; name: string }

export function RoutinePage({ store, id, onClose }: { store: Store; id: string; onClose: () => void }) {
  const [view, setView] = useState<'list' | 'edit' | 'name' | 'add' | 'delete'>('list')
  const [picked, setPicked] = useState<string>()
  const [removed, setRemoved] = useState<Removed>()
  useScreen(`routine-${view}${picked ? '-item' : ''}`)
  const { state } = store
  const routine = state.routines.find((r) => r.id === id)
  if (!routine) return null

  if (view === 'name') {
    const others = state.routines.filter((r) => r !== routine).map((r) => r.name)
    return <TextPage title="루틴 이름" value={routine.name} note="이름은 네 글자까지" check={(text) => checkName('routine', text, others)}
      onDone={(text) => { store.edit((s) => renameRoutine(s, id, text)); setView('edit') }} onCancel={() => setView('edit')} />
  }
  if (view === 'add') {
    return <ExercisePicker store={store} have={routine.items.map((i) => i.exerciseId)} onCancel={() => setView('list')}
      onAdd={(ids) => { store.edit((s) => addExercises(s, store.records, id, ids)); setView('list') }} />
  }

  const rows = routine.items.flatMap((item, index) => {
    const exercise = state.exercises.find((e) => e.id === item.exerciseId)
    return exercise ? [{ item, index, exercise, id: exercise.id, name: exercise.name, small: numbersOf(exercise, item) }] : []
  })
  const editing = view !== 'list'
  const open = rows.find((r) => r.id === picked)
  const remove = (exerciseId: string) => {
    const { item, index, name } = rows.find((r) => r.id === exerciseId)!
    store.edit((s) => removeItem(s, id, exerciseId))
    setRemoved({ item, index, name })
  }
  return (
    <div class="screen">
      <div class="body routine">
        <Back onPress={onClose}>루틴</Back>
        <div class="scroll grow lines">
          <Title action={editing ? '완료' : '편집'} onAction={() => { setRemoved(undefined); setView(editing ? 'list' : 'edit') }}>{routine.name}</Title>
          {editing ? <SortList items={rows} onRemove={remove} onMove={(exerciseId, to) => store.edit((s) => moveItem(s, id, exerciseId, to))} />
            : rows.map((r) => <Line key={r.id} name={r.name} small={r.small} onPress={() => setPicked(r.id)} />)}
          <button class="add" onClick={() => { setRemoved(undefined); setView('add') }}>운동 추가</button>
        </div>
        {view === 'edit' && removed && (
          <Notice button="되돌리기" onPress={() => { store.edit((s) => restoreItem(s, id, removed.item, removed.index)); setRemoved(undefined) }}>
            {withObject(removed.name)} 뺐어요
          </Notice>
        )}
        {view === 'edit' && <div class="routine-actions"><button onClick={() => setView('name')}>이름 바꾸기</button><button onClick={() => setView('delete')}>루틴 삭제</button></div>}
      </div>
      {open && <ItemSheet {...open} onChange={(to) => store.edit((s) => setItem(s, id, open.id, to))} onClose={() => setPicked(undefined)} />}
      {view === 'delete' && <>
        <div class="outside" onClick={() => setView('edit')} />
        <div class="panel ink confirm">
          <h2>{withObject(routine.name)} 삭제할까요?</h2>
          <p>지난 기록은 남아요.</p>
          <div class="pair">
            <button class="primary" onClick={() => setView('edit')}>그대로 두기</button>
            <button class="second dark" onClick={() => { onClose(); store.edit((s) => removeRoutine(s, id)) }}>루틴 삭제</button>
          </div>
        </div>
      </>}
    </div>
  )
}

function ItemSheet({ exercise, item, onChange, onClose }: {
  exercise: Exercise; item: RoutineItem; onChange: (to: Partial<Omit<RoutineItem, 'exerciseId'>>) => void; onClose: () => void
}) {
  const { sets, reps, weight, rest } = item
  const row = (name: string, value: number | string | null, unit: string, onStep: (by: 1 | -1) => void) => <StepRow key={name} name={name} value={value} unit={unit} onStep={onStep} />
  return (
    <Sheet title={exercise.name} onClose={onClose}>
      {exercise.load === 'cardio' ? beforeDials(exercise).map((dial) => row(DIALS[dial].name, dialText(dial, dialValue(item, dial)), DIALS[dial].unit, (by) => {
        const { reps, incline, speed } = stepDial(exercise, item, dial, by)
        onChange({ reps, incline, speed })
      })) : <>
      {row('세트', sets, '세트', (by) => onChange({ sets: sets + by }))}
      {row(exercise.load === 'time' ? '시간' : '횟수', reps, unitOf(exercise.load), (by) => onChange({ reps: reps + by * repStep(exercise.load) }))}
      {!weightless(exercise.load) && row('무게', weight, 'kg', (by) => onChange({ weight: stepWeight(weight, by, exercise.step) }))}
      {row('쉬는 시간', rest, '초', (by) => onChange({ rest: rest + by * 10 }))}
      </>}
      <button class="wide dark" onClick={onClose}>완료</button>
    </Sheet>
  )
}

/** 이름을 쓰고 운동을 고르면 만든다. 그 전에 나가면 아무것도 남지 않는다. */
export function RoutineNew({ store, onDone, onCancel }: { store: Store; onDone: (id: string) => void; onCancel: () => void }) {
  const [name, setName] = useState('')
  const [picking, setPicking] = useState(false)
  useScreen(picking ? 'routine-new-add' : 'routine-new')
  if (!picking) {
    return <TextPage title="새 루틴" value={name} note="이름은 네 글자까지" button="운동 고르기"
      check={(text) => checkName('routine', text, store.state.routines.map((r) => r.name))} onDone={(text) => { setName(text); setPicking(true) }} onCancel={onCancel} />
  }
  return <ExercisePicker store={store} have={[]} onCancel={() => setPicking(false)} onAdd={(exerciseIds) => {
    const id = newId()
    store.edit((s) => addRoutine(s, store.records, { id, name, exerciseIds, slotId: newId() }))
    onDone(id)
  }} />
}
