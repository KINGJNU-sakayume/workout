import { Fragment } from 'preact'
import { dayChoices, monthDays, shiftMonth, type Day } from '../domain/calendar.ts'
import { planName, REST, same, WEEKDAYS } from '../domain/today.ts'
import type { Store } from '../store.ts'
import { useScreen } from '../ui/parts.tsx'

/** 지난 기록을 보고 돌아와도 보던 달이 그대로다. */
export type CalendarView = { month: string; selected?: string }
type Props = { store: Store; view: CalendarView; onView: (view: CalendarView) => void; onDay: (date: string) => void }

export function Calendar({ store, view, onView, onDay }: Props) {
  useScreen('calendar')
  const { state, records, today } = store
  const weeks = monthDays(state, records, today, view.month)
  const press = (day: Day) => {
    if (day.opens === 'records') onDay(day.date)
    else onView({ ...view, selected: view.selected === day.date ? undefined : day.date })
  }
  return (
    <div class="body calendar">
      <div class="heading">
        <h1>{Number(view.month.slice(5))}월</h1>
        <span>
          <button aria-label="지난달" onClick={() => onView({ month: shiftMonth(view.month, -1) })}><Arrow d="M8 2L2 8l6 6" /></button>
          <button aria-label="다음 달" onClick={() => onView({ month: shiftMonth(view.month, 1) })}><Arrow d="M2 2l6 6-6 6" /></button>
        </span>
      </div>
      <div class="week-names">{WEEKDAYS.map((name) => <span key={name}>{name}</span>)}</div>
      <div class="scroll">
        {weeks.map((week, i) => {
          const selected = week.find((d) => d?.opens === 'choices' && d.date === view.selected)
          return (
            <Fragment key={i}>
              <div class="week">
                {week.map((day, j) => day ? <Cell key={day.date} day={day} name={day.plan && planName(state, day.plan)} selected={day === selected} onPress={() => press(day)} />
                  : <span key={j} />)}
              </div>
              {selected && (
                <div class="day-choices" role="group" aria-label={`${Number(selected.date.slice(8))}일에 할 것`}>
                  {dayChoices(state).map((plan) => (
                    <button key={planName(state, plan)} aria-pressed={same(plan, selected.plan!)} onClick={() => store.changeDay(selected.date, plan)}>{planName(state, plan)}</button>
                  ))}
                </div>
              )}
            </Fragment>
          )
        })}
      </div>
    </div>
  )
}

const Arrow = ({ d }: { d: string }) => (
  <svg width="10" height="16" viewBox="0 0 10 16" aria-hidden="true">
    <path d={d} fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
  </svg>
)

function Cell({ day, name, selected, onPress }: { day: Day; name?: string; selected: boolean; onPress: () => void }) {
  const number = Number(day.date.slice(8))
  const said = [`${number}일`, day.rest && REST, day.done.length > 0 && `${day.done.join(', ')} 했음`, name && `${name} ${day.when === 'today' ? '오늘' : '예정'}`]
  const label = (text: string, done: boolean) => <span key={`${done}${text}`} class={[done && 'did', text.length > 3 && 'long'].filter(Boolean).join(' ')}>{text}</span>
  return (
    <button class={`day is-${day.when}${selected ? ' selected' : ''}`} disabled={!day.opens} aria-expanded={day.opens === 'choices' ? selected : undefined}
      aria-label={said.filter(Boolean).join(' ')} onClick={onPress}>
      <b class="num">{number}</b>
      {day.done.map((text) => label(text, true))}
      {day.rest && label(REST, false)}
      {name && label(name, false)}
    </button>
  )
}
