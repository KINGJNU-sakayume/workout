// 루틴과 설정에서 한 단계 들어간 화면이 함께 쓰는 것.
import type { ComponentChildren } from 'preact'
import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { Cancel } from './parts.tsx'

export const Title = ({ children, action, onAction }: { children: ComponentChildren; action?: string; onAction?: () => void }) => (
  <div class="heading"><h1>{children}</h1>{action && <button class="text" onClick={onAction}>{action}</button>}</div>
)

/** 왼쪽 위의 취소와 제목. */
export const Head = ({ onCancel, title }: { onCancel: () => void; title: string }) => <>
  <Cancel onPress={onCancel} />
  <Title>{title}</Title>
</>

export const Next = () => (
  <svg width="8" height="14" viewBox="0 0 8 14" aria-hidden="true">
    <path d="M1.5 1.5L7 7l-5.5 5.5" fill="none" stroke="#8494A3" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
  </svg>
)
export const Fold = ({ open }: { open: boolean }) => (
  <svg class={open ? 'fold up' : 'fold'} width="12" height="8" viewBox="0 0 12 8" aria-hidden="true"><path d="M1 1h10L6 7z" fill="currentColor" /></svg>
)

/** 이름과 오른쪽 화살표가 있는 줄. */
export function Line({ name, small, tall, onPress }: { name: string; small?: string; tall?: boolean; onPress: () => void }) {
  return <button class={tall ? 'line-row tall' : 'line-row'} onClick={onPress}><span><b>{name}</b>{small && <small>{small}</small>}</span><Next /></button>
}

/** 아래에서 올라와 숫자를 고치는 판. */
export const Sheet = ({ title, onClose, children }: { title: string; onClose: () => void; children: ComponentChildren }) => <>
  <div class="outside" onClick={onClose} />
  <div class="sheet" role="dialog" aria-label={title}><h2>{title}</h2>{children}</div>
</>
/** 판의 한 줄. 이름, 숫자, −와 +. */
export const StepRow = ({ name, value, unit, onStep }: { name: string; value: number | string | null; unit: string; onStep: (by: 1 | -1) => void }) => (
  <div>
    <b>{name}</b>
    <span>
      <span class="num">{value ?? '–'}<small> {unit}</small></span>
      <button aria-label={`${name} 줄이기`} onClick={() => onStep(-1)}>−</button>
      <button aria-label={`${name} 늘리기`} onClick={() => onStep(1)}>+</button>
    </span>
  </div>
)

/** 글을 쓰는 한 줄. 열리면 커서가 글 끝에 있다. */
export function Field({ label, value, onInput, link, placeholder, focus = true, onFocus }: {
  label: string; value: string; onInput: (text: string) => void; link?: boolean; placeholder?: string; focus?: boolean; onFocus?: (on: boolean) => void
}) {
  const field = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    const input = field.current!
    if (!focus) return
    input.focus()
    input.setSelectionRange(input.value.length, input.value.length)
    input.scrollLeft = input.scrollWidth
  }, [])
  return (
    <div class={link ? 'field link' : 'field'}>
      <input ref={field} type="text" aria-label={label} value={value} placeholder={placeholder} enterkeyhint="done" autocomplete="off" spellcheck={false}
        {...(link ? { inputMode: 'url' as const, autocapitalize: 'off', autocorrect: 'off' } : {})}
        onInput={(e) => onInput(e.currentTarget.value)} onFocus={() => onFocus?.(true)} onBlur={() => onFocus?.(false)} />
      {value && (
        <button type="button" aria-label="모두 지우기" onMouseDown={(e) => e.preventDefault()} onClick={() => { onInput(''); field.current!.focus() }}>
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 2.5l11 11M13.5 2.5l-11 11" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" /></svg>
        </button>
      )}
    </div>
  )
}

/** 이름과 링크를 쓰는 화면. 누름 막기는 이 화면을 연 쪽에서 한다. */
export function TextPage({ title, value, note, button = '완료', link, check, onDone, onCancel }: {
  title: string; value: string; note?: string; button?: string; link?: boolean
  check: (text: string) => { ok: boolean; message?: string }; onDone: (text: string) => void; onCancel: () => void
}) {
  const [text, setText] = useState(value)
  const { ok, message } = check(text)
  return (
    <div class="screen">
      <form class="body" noValidate onSubmit={(e) => { e.preventDefault(); if (ok) onDone(text) }}>
        <Head onCancel={onCancel} title={title} />
        <div class="space" />
        <Field label={title} value={text} onInput={setText} link={link} />
        <Hint message={message}>{note}</Hint>
        <button class="wide typing-done" disabled={!ok}>{button}</button>
      </form>
    </div>
  )
}

export function Hint({ message, children }: { message?: string; children?: ComponentChildren }) {
  return <div role="status" class={message ? 'hint bad' : 'hint'}>{message ?? children}</div>
}
