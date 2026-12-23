import { historyRows, historyStats, historyTitle, recordsOn } from '../domain/history.ts'
import type { RecordFile } from '../domain/types.ts'
import type { Store } from '../store.ts'
import { Back, useScreen } from '../ui/parts.tsx'

export function History({ store, date, onSummary, onClose }: { store: Store; date: string; onSummary: (r: RecordFile) => void; onClose: () => void }) {
  useScreen('history')
  return (
    <div class="screen history">
      <div class="body">
        <Back onPress={onClose}>달력</Back>
        <div class="scroll">
          {recordsOn(store.records, date).map((r) => (
            <section key={r.id}>
              <h1>{historyTitle(r)}</h1>
              <div class="stats">{historyStats(r)}</div>
              <div class="records">
                {historyRows(r).map(({ name, numbers, memos }) => (
                  <div key={name}>
                    <div><b>{name}</b><span class="num">{numbers}</span></div>
                    {memos.map((text, i) => <p key={i}>{text}</p>)}
                  </div>
                ))}
              </div>
              {r.kind === 'routine' && r.exercises.length > 0 && <button class="wide" onClick={() => onSummary(r)}>요약 이미지 만들기</button>}
            </section>
          ))}
        </div>
      </div>
    </div>
  )
}
