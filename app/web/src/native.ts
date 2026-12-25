import type { Measure } from './domain/cardio.ts'
import type { WatchBatch } from './domain/watch.ts'

export type Alarm = { endsAt: number; body: string }

/** Swift에 부탁하는 일. 브라우저와 테스트에서는 가짜를 쓴다. */
export interface Native {
  readAll(): Promise<Record<string, unknown>>
  /** 파일에 다 쓴 뒤에만 끝난다. */
  write(name: string, value: unknown): Promise<void>
  remove(name: string): Promise<void>
  /** 쓸 수 없는 파일을 지우지 않고 옆으로 옮긴다. */
  setAside(name: string): Promise<void>
  /** 알림을 보내도 되는지 묻는다. 이미 답했으면 다시 묻지 않는다. */
  askForAlarm(): Promise<void>
  /** 쉬는 시간과, 재고 있는 운동이 끝날 때의 알림. 폰이 잠겨 앱이 멈춰도 울리도록 둘을 따로 예약한다. `then`은 이어지는 구간들이 끝날 때의 알림이다. */
  setAlarm(kind: 'rest' | 'timer', endsAt: number | null, body: string, then?: Alarm[]): Promise<void>
  /** 앱이 만료되기 전에 알리도록 예약하거나 지우고, 만료 시각을 돌려준다. 읽을 수 없으면 null이다. */
  renewal(on: boolean): Promise<number | null>
  share(pngBase64: string): Promise<void>
  savePhoto(pngBase64: string): Promise<'saved' | 'denied'>
  openSettings(): Promise<void>
}

/** `status`는 HTTP 상태 번호다. */
export type HubReply = { status: number; text: string }
/** 마지막으로 보낸 것. 잃어도 다시 보내면 된다. */
export type HubSent = { at: number; version: number; /** 보낸 내용의 지문. */ print: string; recordIds: string[] }
/** Life Hub. 로그인과 토큰은 Swift만 안다. */
export interface HubNative {
  hubOpen(): Promise<{ connected: boolean; sent: HubSent | null }>
  /** 로그인 창을 연다. 닫거나 실패하면 거짓이다. */
  hubConnect(): Promise<boolean>
  hubDisconnect(): Promise<void>
  /** `/workout/v1` 아래로만 보낸다. 연결되지 않으면 실패하고, 401이면 다시 연결해야 한다. */
  hubRequest(method: 'GET' | 'PUT' | 'POST', path: string, body?: unknown, version?: number): Promise<HubReply>
  hubSent(sent: HubSent): Promise<void>
}

export type WatchStatus = { reachable: boolean; recording: boolean; /** 다른 운동이 시작돼 워치 기록이 끝났다. */ interrupted: boolean }

export interface WatchNative {
  /** 워치 앱을 깨워 운동 기록을 시작한다. */
  startWatch(kind: Measure): Promise<void>
  /** 늘 전체를 보낸다. 끊겨 있으면 마지막 것만 나중에 간다. */
  sendWatch(text: string): Promise<void>
  /** `receive`가 끝날 때까지 폰이 앱을 재우지 않는다. */
  onWatch(receive: (batches: WatchBatch[]) => Promise<void>, status: (status: WatchStatus) => void): void
}
