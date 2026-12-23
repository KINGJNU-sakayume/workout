export type Tab = 'today' | 'calendar' | 'routines' | 'settings'

const tabs: { id: Tab; name: string; path: string; dots?: [number, number][] }[] = [
  { id: 'today', name: '오늘', path: 'M3 9v6M6 6.5v11M18 6.5v11M21 9v6M6 12h12' },
  { id: 'calendar', name: '달력', path: 'M4 6.5h16v13H4zM4 10.5h16M8.5 4v4M15.5 4v4' },
  { id: 'routines', name: '루틴', path: 'M4 9a8 8 0 0 1 14-2.5M20 15a8 8 0 0 1-14 2.5M18.5 3v4h-4M5.5 21v-4h4' },
  { id: 'settings', name: '설정', path: 'M4 8h9M19 8h1M4 16h1M11 16h9', dots: [[16, 8], [8, 16]] },
]
export const tabName = (id: Tab) => tabs.find((t) => t.id === id)!.name

export function TabBar({ tab, onSelect }: { tab: Tab; onSelect: (tab: Tab) => void }) {
  return (
    <nav class="tabs">
      {tabs.map((t) => (
        <button key={t.id} aria-current={t.id === tab ? 'page' : undefined} onClick={() => onSelect(t.id)}>
          <svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true">
            <path d={t.path} />{t.dots?.map(([x, y]) => <circle cx={x} cy={y} r="2.6" />)}
          </svg>
          {t.name}
        </button>
      ))}
    </nav>
  )
}
