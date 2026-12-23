import { useState } from 'preact/hooks'
import { describe, todayExercises, type TodayExercise } from '../domain/numbers.ts'
import { runStats, type RunDay, type RunStats } from '../domain/run.ts'
import { choices, planName, restView, todayView, type RestView } from '../domain/today.ts'
import type { RecordFile } from '../domain/types.ts'
import type { Store } from '../store.ts'
import { Check, useScreen } from '../ui/parts.tsx'

function List({ rows }: { rows: { name: string; numbers: string }[] }) {
  return (
    <div class="list scroll">
      {rows.map((row, i) => <div key={i}><span>{row.name}</span><span class="num">{row.numbers}</span></div>)}
    </div>
  )
}
const planned = (list: TodayExercise[]) => list.map((e) => ({ name: e.exercise.name, numbers: describe(e) }))
const finished = (record: RecordFile) => record.exercises.map(({ name, load, sets }) => ({
  name, numbers: describe({ exercise: { id: '', name, part: '', load, step: 0 }, sets, rest: 0 }),
}))

type Props = { store: Store; onSummary: (record: RecordFile) => void; onNewRoutine: () => void }

export function Today({ store, onSummary, onNewRoutine }: Props) {
  useScreen('today')
  const [open, setOpen] = useState(false)
  const { state, records, today } = store
  if (state.routines.length === 0) {
    return <div class="body today"><div class="none"><h1>루틴이 없어요</h1><button class="primary" onClick={onNewRoutine}>새 루틴 만들기</button></div></div>
  }
  const { plan, name, done } = todayView(state, records, today)
  const exercises = plan.kind === 'routine' ? todayExercises(state, plan.routineId, records, today).list : []
  return (
    <div class={open ? 'body today open' : 'body today'} onClick={() => setOpen(false)}>
      <div class="headline">
        <h1>오늘은</h1>
        <div>
          <button class="now" aria-expanded={open} aria-label={`${name}, 바꾸기`} onClick={(e) => { e.stopPropagation(); setOpen(!open) }}>
            <span>{name}</span>
            <svg width="18" height="12" viewBox="0 0 18 12" aria-hidden="true">
              <path d="M1.5 1.5h15L9 10.5z" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round" />
            </svg>
          </button>
          {open && choices(state, records, today).map((choice) => (
            <button key={planName(state, choice)} onClick={() => store.changeToday(choice)}>{planName(state, choice)}</button>
          ))}
        </div>
      </div>
      <div class="content">
        {plan.kind === 'rest' ? <Lasts store={store} view={restView(state, records, today)} />
          : plan.kind === 'run' ? <>
            <Runs stats={runStats(records, today)} today={today} />
            {!done && <button class="primary" onClick={() => store.startRun()}>운동 시작</button>}
          </> : done ? <>
            <List rows={finished(done)} />
            <button class="primary quiet" onClick={() => onSummary(done)}>오늘 요약 보기</button>
          </> : <>
            <List rows={planned(exercises)} />
            <button class="primary" disabled={exercises.length === 0} onClick={() => store.startWorkout(plan.routineId)}>운동 시작</button>
          </>}
      </div>
    </div>
  )
}

const RunNumbers = ({ run }: { run: RunDay }) => (
  <div class="lasts run">
    <div><div class="num">{run.km.toFixed(1)}<span> km</span></div><div class="small">거리</div></div>
    <div><div class="num">{run.minutes}<span> 분</span></div><div class="small">시간</div></div>
    <div><div class="num">{run.pace}</div><div class="small">1km마다</div></div>
  </div>
)

/** 러닝 날. 막대는 0에서 시작하고 남는 높이를 모두 쓴다. */
function Runs({ stats, today }: { stats?: RunStats; today: string }) {
  if (!stats) return <div class="no-run">아직 러닝 기록이 없어요</div>
  const { last, month, bars } = stats
  const longest = Math.max(...bars.map((b) => b.km), 0.1)
  return <>
    {last.date === today ? <div class="small ran"><Check />오늘 러닝</div> : <div class="small" style="margin-top: 24px">지난번 러닝</div>}
    <RunNumbers run={last} />
    <div class="recent"><span>최근 거리</span><span class="num">이번 달 {month.count}번, {month.km.toFixed(1)} km</span></div>
    <div class="chart" role="img" aria-label={`최근 러닝 ${bars.length}번의 거리. ${bars.map((b) => `${b.km.toFixed(1)}km`).join(', ')}`}>
      {bars.map((b) => (
        <div key={b.date}><span class="num">{b.km.toFixed(1)}</span><i style={{ flexGrow: b.km / longest }} /><i class="air" style={{ flexGrow: 1 - b.km / longest }} /></div>
      ))}
    </div>
    <div class="dates">{bars.map((b) => <span key={b.date} class="num">{Number(b.date.slice(5, 7))}/{Number(b.date.slice(8))}</span>)}</div>
  </>
}

/** 쉬는 날. */
function Lasts({ store: { state, records, today }, view: { last, next } }: { store: Store; view: RestView }) {
  const run = next?.plan.kind === 'run' && runStats(records, today)?.last
  const columns = last.length > 4 ? Math.ceil(last.length / 2) : last.length
  return <>
    <div class="small" style="margin-top: 24px">마지막으로 한 날</div>
    <div class="lasts" style={{ gridTemplateColumns: `repeat(${columns}, auto)` }}>
      {last.map(({ name, days }) => (
        <div key={name}>
          <div class="num">{days === null ? '−' : days === 0 ? '오늘' : <>{days}<span> 일 전</span></>}</div>
          <div class="small">{name}</div>
        </div>
      ))}
    </div>
    {next && <div class="next">{next.title}</div>}
    {run && <RunNumbers run={run} />}
    {next?.plan.kind === 'routine' && <List rows={planned(todayExercises(state, next.plan.routineId, records, today).list)} />}
  </>
}
