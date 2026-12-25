import { render } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import type { AppState, RecordFile } from './domain/types.ts'
import { presses } from './ui/press.ts'
import { listenForSwipe } from './ui/swipe.ts'
import { HubLink } from './hub.ts'
import type { HubNative, Native, WatchNative } from './native.ts'
import { Calendar, type CalendarView } from './screens/Calendar.tsx'
import { Exercises } from './screens/Exercises.tsx'
import { History } from './screens/History.tsx'
import { RunPreset, SoloPreset } from './screens/Presets.tsx'
import { Cycle, RoutineNew, RoutinePage, Routines } from './screens/Routines.tsx'
import { GymName, Settings } from './screens/Settings.tsx'
import { Summary } from './screens/Summary.tsx'
import { Today } from './screens/Today.tsx'
import { Workout } from './screens/Workout.tsx'
import { Store } from './store.ts'
import { TabBar, type Tab } from './ui/TabBar.tsx'
import { WatchLink } from './watch.ts'

/** 탭에서 한 단계 들어간 화면. */
export type Page = { at: 'day'; date: string } | { at: 'order' | 'new-routine' | 'exercises' | 'gym' | 'run-preset' | 'solo-preset' } | { at: 'routine'; id: string }
type Props = { store: Store; watch: WatchLink; hub: HubLink; native: Native; now: () => Date; opened?: 'order' | 'end' | 'memo'; summary?: RecordFile; tab?: Tab; page?: Page; selected?: string }

export function App({ store, watch, hub, native, now, opened, summary, ...first }: Props) {
  const [, redraw] = useState(0)
  const [tab, setTab] = useState<Tab>(first.tab ?? 'today')
  const [page, setPage] = useState<Page | null>(first.page ?? null)
  const [calendar, setCalendar] = useState<CalendarView>({ month: store.today.slice(0, 7), selected: first.selected })
  const [shown, setShown] = useState<RecordFile | null>(summary ?? null)
  useEffect(() => store.subscribe(() => redraw((n) => n + 1)), [store])
  // 앱을 열 때와 다시 볼 때 승인된 계획을 받고, 못 보낸 기록을 보낸다.
  useEffect(() => {
    void hub.open().catch(() => {})
    const look = () => { if (document.visibilityState === 'visible') void hub.sync() }
    document.addEventListener('visibilitychange', look)
    return () => document.removeEventListener('visibilitychange', look)
  }, [hub])
  // 러닝과 따로 한 유산소는 요약 이미지가 없다. 오늘 화면에 바로 숫자가 나온다.
  const onEnd = (record: RecordFile | null) => { if (record && record.kind !== 'routine') setTab('today'); else setShown(record) }
  useEffect(() => { watch.onEnd = onEnd }, [watch])
  // 자정이 지난 뒤 다시 열면 오늘이 바뀐다.
  useEffect(() => {
    const draw = () => redraw((n) => n + 1)
    document.addEventListener('visibilitychange', draw)
    return () => document.removeEventListener('visibilitychange', draw)
  }, [])

  const { active } = store
  const alarm = store.state.restAlarm ?? true
  // 유산소의 시간이 다 되면 어느 화면을 보고 있든 마친 것으로 적는다.
  const endsAt = active?.timer?.pausedAt === undefined ? active?.timer?.endsAt : undefined
  useEffect(() => {
    if (endsAt === undefined) return
    const settle = () => store.settleTimer()
    const timer = setTimeout(settle, Math.max(0, endsAt - now().getTime()) + 20)
    document.addEventListener('visibilitychange', settle)
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', settle) }
  }, [endsAt])
  const timing = endsAt !== undefined
  useEffect(() => { if (active && (alarm || timing)) void native.askForAlarm().catch(() => {}) }, [active?.id, timing])

  // 새로 설치한 뒤 처음 열 때 새 만료 시각으로 다시 예약된다.
  const renewal = store.state.renewalAlarm ?? true
  const [expires, setExpires] = useState<number | null>(null)
  useEffect(() => {
    void native.renewal(renewal).then((at) => {
      setExpires(at)
      if (renewal && at !== null) return native.askForAlarm()
    }).catch(() => {})
  }, [renewal])

  if (active) return <Workout store={store} watch={watch} now={now} onEnd={onEnd} opened={opened} />
  if (shown) return <Summary record={shown} past={page?.at === 'day' && shown.date !== store.today} native={native} onClose={() => setShown(null)} />
  const close = () => setPage(null)
  switch (page?.at) {
    case 'day': return <History store={store} date={page.date} onSummary={setShown} onClose={close} />
    case 'order': return <Cycle store={store} onClose={close} />
    case 'routine': return <RoutinePage key={page.id} store={store} id={page.id} onClose={close} />
    case 'new-routine': return <RoutineNew store={store} onDone={(id) => { setTab('routines'); setPage({ at: 'routine', id }) }} onCancel={close} />
    case 'run-preset': return <RunPreset store={store} onClose={close} />
    case 'solo-preset': return <SoloPreset store={store} onClose={close} />
    case 'exercises': return <Exercises store={store} onClose={close} />
    case 'gym': return <GymName store={store} onClose={close} />
  }
  const select = (next: Tab) => {
    // 달력은 누를 때마다 이번 달로 돌아온다.
    if (next === 'calendar') setCalendar({ month: store.today.slice(0, 7) })
    setTab(next)
  }
  return (
    <div class="screen">
      {tab === 'today' ? <Today store={store} onSummary={setShown} onNewRoutine={() => setPage({ at: 'new-routine' })} />
        : tab === 'calendar' ? <Calendar store={store} view={calendar} onView={setCalendar} onDay={(date) => setPage({ at: 'day', date })} />
          : tab === 'routines' ? <Routines store={store} onOrder={() => setPage({ at: 'order' })} onRoutine={(id) => setPage({ at: 'routine', id })} onNew={() => setPage({ at: 'new-routine' })}
            onRun={() => setPage({ at: 'run-preset' })} onSolo={() => setPage({ at: 'solo-preset' })} />
            : <Settings store={store} hub={hub} native={native} expires={expires} onExercises={() => setPage({ at: 'exercises' })} onGym={() => setPage({ at: 'gym' })} />}
      <TabBar tab={tab} onSelect={select} />
    </div>
  )
}

const block = (e: Event) => {
  if (presses.allows()) return
  e.stopPropagation()
  e.preventDefault()
}

/** 저장된 것을 읽지 못하면 빈 앱을 보여주지 않고 읽힐 때까지 다시 한다. */
export async function mount(native: Native & WatchNative & HubNative, now: () => Date, seed: AppState, options: Omit<Props, 'store' | 'watch' | 'hub' | 'native' | 'now'> = {}): Promise<Store> {
  let store: Store | undefined
  while (!store) {
    store = await Store.open(native, now, seed).catch(() => undefined)
    if (!store) await new Promise((resolve) => setTimeout(resolve, 1000))
  }
  document.addEventListener('click', block, true)
  listenForSwipe()
  const watch = new WatchLink(store, native, now)
  const hub = new HubLink(store, native, now)
  render(<App store={store} watch={watch} hub={hub} native={native} now={now} {...options} />, document.getElementById('app')!)
  return store
}
