import { render } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { nextText } from './domain/text.ts'
import type { AppState, RecordFile } from './domain/types.ts'
import { presses } from './ui/press.ts'
import type { Native } from './native.ts'
import { Summary } from './screens/Summary.tsx'
import { Today } from './screens/Today.tsx'
import { Workout } from './screens/Workout.tsx'
import { Store } from './store.ts'
import { TabBar, tabName, type Tab } from './ui/TabBar.tsx'

type Props = { store: Store; native: Native; now: () => Date; opened?: 'order' | 'end' | 'memo'; summary?: RecordFile }

export function App({ store, native, now, opened, summary }: Props) {
  const [, redraw] = useState(0)
  const [tab, setTab] = useState<Tab>('today')
  const [shown, setShown] = useState<RecordFile | null>(summary ?? null)
  useEffect(() => store.subscribe(() => redraw((n) => n + 1)), [store])
  // 자정이 지난 뒤 다시 열면 오늘이 바뀐다.
  useEffect(() => {
    const draw = () => redraw((n) => n + 1)
    document.addEventListener('visibilitychange', draw)
    return () => document.removeEventListener('visibilitychange', draw)
  }, [])

  const { active } = store
  useEffect(() => { if (active) void native.askForAlarm().catch(() => {}) }, [active?.id])
  const endsAt = active?.rest?.endsAt ?? null
  const body = active && endsAt ? nextText(active) : ''
  useEffect(() => { void native.setRestAlarm(endsAt, body).catch(() => {}) }, [endsAt, body])

  if (active) return <Workout store={store} now={now} onEnd={setShown} opened={opened} />
  if (shown) return <Summary record={shown} native={native} onClose={() => setShown(null)} />
  return (
    <div class="screen">
      {tab === 'today' ? <Today store={store} onSummary={setShown} onNewRoutine={() => setTab('routines')} />
        : <div class="body placeholder"><h1>{tabName(tab)}</h1></div>}
      <TabBar tab={tab} onSelect={setTab} />
    </div>
  )
}

const block = (e: Event) => {
  if (presses.allows()) return
  e.stopPropagation()
  e.preventDefault()
}

/** 저장된 것을 읽지 못하면 빈 앱을 보여주지 않고 읽힐 때까지 다시 한다. */
export async function mount(native: Native, now: () => Date, seed: AppState, options: Pick<Props, 'opened' | 'summary'> = {}): Promise<Store> {
  let store: Store | undefined
  while (!store) {
    store = await Store.open(native, now, seed).catch(() => undefined)
    if (!store) await new Promise((resolve) => setTimeout(resolve, 1000))
  }
  document.addEventListener('click', block, true)
  render(<App store={store} native={native} now={now} {...options} />, document.getElementById('app')!)
  return store
}
