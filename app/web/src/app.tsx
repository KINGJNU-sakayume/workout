import type { AppState } from './domain/types.ts'
import { mount } from './main.tsx'
import type { WatchBatch } from './domain/watch.ts'
import type { Native, WatchNative, WatchStatus } from './native.ts'
import seed from './seed.json'

type Handler = { postMessage(message: unknown): Promise<unknown> }
const swift = (window as unknown as { webkit: { messageHandlers: { workout: Handler } } }).webkit.messageHandlers.workout
const ask = (type: string, values: object = {}) => swift.postMessage({ type, ...values })

/** 파일 내용은 글로 주고받아 숫자나 빈 값이 바뀌지 않게 한다. */
const native: Native & WatchNative = {
  async readAll() {
    const files = await ask('readAll') as Record<string, string>
    return Object.fromEntries(Object.entries(files).map(([name, text]) => [name, JSON.parse(text)]))
  },
  async write(name, value) { await ask('write', { name, text: JSON.stringify(value) }) },
  async remove(name) { await ask('remove', { name }) },
  async setAside(name) { await ask('setAside', { name }) },
  async askForAlarm() { await ask('askForAlarm') },
  async setAlarm(kind, endsAt, body) { await ask('alarm', { kind, endsAt, body }) },
  /** Swift의 빈 값은 undefined로 온다. */
  async renewal(on) { return (await ask('renewal', { on }) as number | undefined) ?? null },
  async share(png) { await ask('share', { png }) },
  async savePhoto(png) { return await ask('savePhoto', { png }) as 'saved' | 'denied' },
  async openSettings() { await ask('openSettings') },
  async startWatch(kind) { await ask('startWatch', { kind }) },
  async sendWatch(text) { await ask('sendWatch', { text }) },
  onWatch(receive, status) {
    Object.assign(window, {
      fromWatch: (text: string) => receive(JSON.parse(text) as WatchBatch[]),
      watchStatus: (s: WatchStatus) => status(s),
    })
    void ask('watchReady')
  },
}

void mount(native, () => new Date(), seed as AppState)
