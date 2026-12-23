const SETTLE = 400

/** 화면이 바뀌면 전 버튼 자리에 새 버튼이 온다. 두 번 누른 것이 새 버튼에 닿지 않게 잠깐 막는다. */
export class PressGuard {
  private readonly now: () => number
  private kind: string | undefined
  private since = -Infinity

  constructor(now: () => number) { this.now = now }

  show(kind: string): void {
    if (kind === this.kind) return
    if (this.kind !== undefined) this.since = this.now()
    this.kind = kind
  }

  allows(): boolean {
    return this.now() - this.since >= SETTLE
  }
}

export const presses = new PressGuard(() => performance.now())
