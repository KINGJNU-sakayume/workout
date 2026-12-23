/** Swift에 부탁하는 일. 브라우저와 테스트에서는 가짜를 쓴다. */
export interface Native {
  readAll(): Promise<Record<string, unknown>>
  /** 파일에 다 쓴 뒤에만 끝난다. */
  write(name: string, value: unknown): Promise<void>
  remove(name: string): Promise<void>
  setRestAlarm(endsAt: number | null, body: string): Promise<void>
  share(pngBase64: string): Promise<void>
  savePhoto(pngBase64: string): Promise<'saved' | 'denied'>
  openSettings(): Promise<void>
}
