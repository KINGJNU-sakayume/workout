import type { AppState } from './domain/types.ts'
import { mount } from './main.tsx'
import type { Native } from './native.ts'
import seed from './seed.json'

type Handler = { postMessage(message: unknown): Promise<unknown> }
const swift = (window as unknown as { webkit: { messageHandlers: { workout: Handler } } }).webkit.messageHandlers.workout
const ask = (type: string, values: object = {}) => swift.postMessage({ type, ...values })

/** 파일 내용은 글로 주고받아 숫자나 빈 값이 바뀌지 않게 한다. */
const native: Native = {
  async readAll() {
    const files = await ask('readAll') as Record<string, string>
    return Object.fromEntries(Object.entries(files).map(([name, text]) => [name, JSON.parse(text)]))
  },
  async write(name, value) { await ask('write', { name, text: JSON.stringify(value) }) },
  async remove(name) { await ask('remove', { name }) },
  async setAside(name) { await ask('setAside', { name }) },
  async askForAlarm() { await ask('askForAlarm') },
  async setRestAlarm(endsAt, body) { await ask('restAlarm', { endsAt, body }) },
  async share(png) { await ask('share', { png }) },
  async savePhoto(png) { return await ask('savePhoto', { png }) as 'saved' | 'denied' },
  async openSettings() { await ask('openSettings') },
}

void mount(native, () => new Date(), seed as AppState)
