import { useState } from 'preact/hooks'
import { cardioText } from '../domain/cardio.ts'
import { describe, todayExercises, type TodayExercise } from '../domain/numbers.ts'
import { goalView, lastRun, runStats, type GoalView, type RunDay, type RunStats } from '../domain/run.ts'
import { soloView } from '../domain/solo.ts'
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
  const [open, setOpen] = useState<'today' | 'solo' | null>(null)
  const { state, records, today } = store
  if (state.routines.length === 0) {
    return <div class="body today"><div class="none"><h1>루틴이 없어요</h1><button class="primary" onClick={onNewRoutine}>새 루틴 만들기</button></div></div>
  }
  const { plan, name, done } = todayView(state, records, today)
  const exercises = plan.kind === 'routine' ? todayExercises(state, plan.routineId, records, today).list : []
  const goal = plan.kind === 'run' && !done ? goalView(state) : undefined
  const solo = <Solo store={store} open={open === 'solo'} onOpen={(yes) => setOpen(yes ? 'solo' : null)} />
  return (
    <div class={`body today ${open === 'today' ? 'open' : open === 'solo' ? 'picking' : ''}`} onClick={() => setOpen(null)}>
      <div class="headline">
        <h1>오늘은</h1>
        <div>
          <button class="now" aria-expanded={open === 'today'} aria-label={`${name}, 바꾸기`} onClick={(e) => { e.stopPropagation(); setOpen(open === 'today' ? null : 'today') }}>
            <span>{name}</span>
            <svg width="18" height="12" viewBox="0 0 18 12" aria-hidden="true">
              <path d="M1.5 1.5h15L9 10.5z" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round" />
            </svg>
          </button>
          {open === 'today' && choices(state, records, today).map((choice) => (
            <button key={planName(state, choice)} onClick={() => store.changeToday(choice)}>{planName(state, choice)}</button>
          ))}
        </div>
      </div>
      <div class="content">
        {plan.kind === 'rest' ? <><Lasts store={store} view={restView(state, records, today)} />{solo}</>
          : plan.kind === 'run' ? <>
            {goal ? <Goal goal={goal} last={lastRun(records)} /> : <Runs stats={runStats(records, today)} old={lastRun(records)} today={today} />}
            {solo}
            {!done && <button class="primary" onClick={() => store.startRun()}>운동 시작</button>}
          </> : done ? <>
            <List rows={finished(done)} />
            {solo}
            <button class="primary quiet" onClick={() => onSummary(done)}>오늘 요약 보기</button>
          </> : <>
            <List rows={planned(exercises)} />
            {solo}
            <button class="primary" disabled={exercises.length === 0} onClick={() => store.startWorkout(plan.routineId)}>운동 시작</button>
          </>}
      </div>
    </div>
  )
}

/** 차례와 상관없이 따로 하는 유산소. 이름을 누르면 나머지가 아래로 이어진다. */
function Solo({ store, open, onOpen }: { store: Store; open: boolean; onOpen: (yes: boolean) => void }) {
  const [picked, setPicked] = useState<string>()
  const view = soloView(store.state, store.records, store.today, picked)
  if (!view) return null
  const { exercise, numbers, done, others } = view
  return (
    <div class="solo">
      <div>
        <button class="what" aria-expanded={open} aria-label={`따로 하는 유산소, ${exercise.name}${done ? ', 오늘 했음' : ''}, 바꾸기`} onClick={(e) => { e.stopPropagation(); onOpen(!open) }}>
          <span>{done && <Check />}{exercise.name}<svg width="12" height="8" viewBox="0 0 18 12" aria-hidden="true">
            <path d="M1.5 1.5h15L9 10.5z" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round" />
          </svg></span>
          <span class="small">{cardioText(numbers)}</span>
        </button>
        {open && others.map((e) => <button key={e.id} onClick={() => setPicked(e.id)}>{e.name}</button>)}
      </div>
      <button class="go" onClick={() => store.startSolo(exercise.id)}>{done ? '한 번 더' : '따로 시작'}</button>
    </div>
  )
}

const RunNumbers = ({ run }: { run: Omit<RunDay, 'date'> }) => (
  <div class="lasts run">
    <div><div class="num">{run.km.toFixed(1)}<span> km</span></div><div class="small">거리</div></div>
    <div><div class="num">{run.minutes}<span> 분</span></div><div class="small">시간</div></div>
    <div><div class="num">{run.pace}</div><div class="small">1km마다</div></div>
  </div>
)

const shortDate = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8))}`

/** 클로드와 정한 러닝 목표. 구간이 많으면 목록만 스크롤한다. */
function Goal({ goal, last }: { goal: GoalView; last?: ReturnType<typeof lastRun> }) {
  return <>
    <div class="small" style="margin-top: 24px">오늘 목표</div>
    <RunNumbers run={goal} />
    <List rows={goal.rows} />
    {goal.note && <div class="said"><b>클로드</b> {goal.note}</div>}
    {last && (
      <div class="last-run"><span>지난번 러닝</span>
        <span class="num">{Number(last.date.slice(5, 7))}월 {Number(last.date.slice(8))}일{last.minutes !== null && `, ${last.minutes}분`}</span>
      </div>
    )}
  </>
}

/** 러닝 날. 막대는 0에서 시작하고 남는 높이를 모두 쓴다. */
function Runs({ stats, old, today }: { stats?: RunStats; old?: ReturnType<typeof lastRun>; today: string }) {
  if (!stats && !old) return <div class="no-run">아직 러닝 기록이 없어요</div>
  const when = (date: string) => (date === today ? <div class="small ran"><Check />오늘 러닝</div> : <div class="small" style="margin-top: 24px">지난번 러닝</div>)
  // 거리를 모르는 예전 러닝만 있다.
  if (!stats) {
    const { date, minutes } = old!
    return <>
      {when(date)}
      <div class="lasts old">
        <div><div class="num">{shortDate(date)}</div><div class="small">날짜</div></div>
        {minutes !== null && <div><div class="num">{minutes}<span> 분</span></div><div class="small">시간</div></div>}
      </div>
    </>
  }
  const { last, month, bars } = stats
  const longest = Math.max(...bars.map((b) => b.km), 0.1)
  return <>
    {when(last.date)}
    <RunNumbers run={last} />
    <div class="recent"><span>최근 거리</span><span class="num">이번 달 {month.count}번, {month.km.toFixed(1)} km</span></div>
    <div class="chart" role="img" aria-label={`최근 러닝 ${bars.length}번의 거리. ${bars.map((b) => `${b.km.toFixed(1)}km`).join(', ')}`}>
      {bars.map((b) => (
        <div key={b.date}><span class="num">{b.km.toFixed(1)}</span><i style={{ flexGrow: b.km / longest }} /><i class="air" style={{ flexGrow: 1 - b.km / longest }} /></div>
      ))}
    </div>
    <div class="dates">{bars.map((b) => <span key={b.date} class="num">{shortDate(b.date)}</span>)}</div>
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
