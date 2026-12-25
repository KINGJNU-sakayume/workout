// 루틴 탭에서 러닝의 구간과 따로 하는 유산소의 숫자를 미리 정하는 화면.
import { useState } from 'preact/hooks'
import { CARDIO_PART, beforeDials, cardioText, dialText, DIALS, dialValue, stepDial } from '../domain/cardio.ts'
import { addSection, clearSolo, MOST_SECTIONS, moveSection, removeSection, restoreSection, runExercise, RUNNING, setSection, setSolo, soloList, WALKING } from '../domain/preset.ts'
import { setNumbersOf } from '../domain/run.ts'
import { withObject } from '../domain/text.ts'
import { RUN } from '../domain/today.ts'
import type { Exercise, RunSection, SetNumbers } from '../domain/types.ts'
import { newId, type Store } from '../store.ts'
import { Line, Sheet, StepRow, Title } from '../ui/pages.tsx'
import { Back, Notice, useScreen } from '../ui/parts.tsx'
import { SortList } from '../ui/SortList.tsx'

const Dials = ({ exercise, numbers, onChange }: { exercise: Exercise; numbers: SetNumbers; onChange: (to: SetNumbers) => void }) => <>
  {beforeDials(exercise).map((dial) => (
    <StepRow key={dial} name={DIALS[dial].name} value={dialText(dial, dialValue(numbers, dial))} unit={DIALS[dial].unit} onStep={(by) => onChange(stepDial(exercise, numbers, dial, by))} />
  ))}
</>

export function RunPreset({ store, onClose }: { store: Store; onClose: () => void }) {
  const [editing, setEditing] = useState(false)
  const [picked, setPicked] = useState<string>()
  const [removed, setRemoved] = useState<{ section: RunSection; index: number }>()
  useScreen(`run-preset${editing ? '-edit' : picked ? '-item' : ''}`)
  const sections = store.state.runSections ?? []
  const exercise = runExercise(store.state)
  const total = setNumbersOf(sections)
  const at = sections.findIndex((s) => s.id === picked)
  const rows = sections.map((s) => ({ id: s.id, name: s.name ?? '', small: cardioText(s) }))
  const remove = (id: string) => {
    const index = sections.findIndex((s) => s.id === id)
    store.edit((s) => removeSection(s, id))
    setRemoved({ section: sections[index], index })
  }
  const add = () => {
    const id = newId()
    setRemoved(undefined)
    setEditing(false)
    store.edit((s) => addSection(s, id))
    setPicked(id)
  }
  return (
    <div class="screen">
      <div class="body routine">
        <Back onPress={onClose}>루틴</Back>
        <div class="scroll grow lines">
          <Title action={editing ? '완료' : sections.length ? '편집' : undefined} onAction={() => { setRemoved(undefined); setEditing(!editing) }}>{RUN}</Title>
          <p class="total">{total ? `${total.minutes}분, ${total.km.toFixed(1)}km` : '지난번 숫자로 시작'}</p>
          {editing ? <SortList items={rows} onRemove={remove} onMove={(id, to) => store.edit((s) => moveSection(s, id, to))} />
            : rows.map((r) => <Line key={r.id} name={r.name} small={r.small} onPress={() => setPicked(r.id)} />)}
          {sections.length < MOST_SECTIONS && <button class="add" onClick={add}>구간 추가</button>}
        </div>
        {editing && removed && (
          <Notice button="되돌리기" onPress={() => { store.edit((s) => restoreSection(s, removed.section, removed.index)); setRemoved(undefined) }}>
            {withObject(removed.section.name ?? '구간')} 뺐어요
          </Notice>
        )}
      </div>
      {!editing && at >= 0 && exercise && (
        <Sheet title={`${at + 1}구간`} onClose={() => setPicked(undefined)}>
          <nav class="modes" role="tablist">
            {[WALKING, RUNNING].map((name) => (
              <button key={name} role="tab" aria-selected={sections[at].name === name} onClick={() => store.edit((s) => setSection(s, sections[at].id, { name }))}>{name}</button>
            ))}
          </nav>
          <Dials exercise={exercise} numbers={sections[at]} onChange={({ reps, speed }) => store.edit((s) => setSection(s, sections[at].id, { reps, speed }))} />
          <button class="wide dark" onClick={() => setPicked(undefined)}>완료</button>
        </Sheet>
      )}
    </div>
  )
}

export function SoloPreset({ store, onClose }: { store: Store; onClose: () => void }) {
  const [picked, setPicked] = useState<string>()
  useScreen(`solo-preset${picked ? '-item' : ''}`)
  const rows = soloList(store.state, store.records)
  const open = rows.find((r) => r.exercise.id === picked)
  const close = () => setPicked(undefined)
  const save = (numbers: SetNumbers) => store.edit((s) => setSolo(s, picked!, numbers))
  return (
    <div class="screen">
      <div class="body routine">
        <Back onPress={onClose}>루틴</Back>
        <div class="scroll grow lines">
          <Title>{CARDIO_PART}</Title>
          {rows.map(({ exercise, small }) => <Line key={exercise.id} name={exercise.name} small={small} onPress={() => setPicked(exercise.id)} />)}
        </div>
      </div>
      {open && (
        <Sheet title={open.exercise.name} onClose={close}>
          <Dials exercise={open.exercise} numbers={open.numbers} onChange={save} />
          {/* 보이는 숫자를 그대로 쓰겠다는 뜻이므로, 고치지 않았어도 정한다. */}
          <button class="wide dark" onClick={() => { save(open.numbers); close() }}>완료</button>
          {open.chosen && <button class="unset" onClick={() => { store.edit((s) => clearSolo(s, picked!)); close() }}>지난번 숫자로 시작하기</button>}
        </Sheet>
      )}
    </div>
  )
}
