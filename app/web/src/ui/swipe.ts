// 왼쪽 가장자리에서 밀어 이전으로 가기. 왼쪽 위의 돌아가기를 누른 것과 똑같다.
const EDGE = 24
const FAR = 80
const SLOP = 8

export class EdgeSwipe {
  private from: { x: number; y: number } | null = null
  private sideways = false
  private shift = 0

  start(x: number, y: number): void {
    this.cancel()
    if (x <= EDGE) this.from = { x, y }
  }

  /** 화면을 오른쪽으로 옮길 만큼. 위아래로 굴리는 중이면 0이다. */
  move(x: number, y: number): number {
    if (!this.from) return 0
    const dx = x - this.from.x, dy = Math.abs(y - this.from.y)
    if (!this.sideways) {
      if (Math.max(Math.abs(dx), dy) < SLOP) return 0
      if (dx <= dy) { this.cancel(); return 0 }
      this.sideways = true
    }
    return this.shift = Math.max(0, dx)
  }

  /** 밀고 있는 중인지. 이때는 목록이 함께 굴러가지 않게 한다. */
  get swiping(): boolean { return this.sideways }

  end(): boolean {
    const back = this.shift >= FAR
    this.cancel()
    return back
  }

  cancel(): void {
    this.from = null
    this.sideways = false
    this.shift = 0
  }
}

/** 세트 줄을 왼쪽으로 밀어 빼기. 위아래로 굴리는 것과, 오른쪽으로 미는 이전으로 가기는 건드리지 않는다. */
export class RowSwipe {
  private from: { x: number; y: number } | null = null
  private sideways = false
  private shift = 0

  start(x: number, y: number): void {
    this.cancel()
    this.from = { x, y }
  }

  /** 줄을 옮길 만큼. 왼쪽이면 음수이고 오른쪽으로는 가지 않는다. */
  move(x: number, y: number): number {
    if (!this.from) return 0
    const dx = x - this.from.x, dy = Math.abs(y - this.from.y)
    if (!this.sideways) {
      if (Math.max(Math.abs(dx), dy) < SLOP) return 0
      if (-dx <= dy) { this.cancel(); return 0 }
      this.sideways = true
    }
    return this.shift = Math.min(0, dx)
  }

  get swiping(): boolean { return this.sideways }

  end(): boolean {
    const far = this.shift <= -FAR
    this.cancel()
    return far
  }

  cancel(): void {
    this.from = null
    this.sideways = false
    this.shift = 0
  }
}

/** 열린 시트가 있으면 그것을 닫고, 없으면 화면이 손가락을 따라온다. 돌아갈 곳이 없는 화면은 그대로 있다. */
export function listenForSwipe(): void {
  const swipe = new EdgeSwipe()
  let screen: HTMLElement | null = null
  const target = () => document.querySelector<HTMLElement>('.outside') ?? document.querySelector<HTMLElement>('[data-back]')
  const rest = () => { if (screen) screen.style.transform = ''; screen = null }

  document.addEventListener('touchstart', (e) => {
    rest()
    swipe.cancel()
    const to = target()
    if (e.touches.length !== 1 || !to) return
    swipe.start(e.touches[0].clientX, e.touches[0].clientY)
    if (to.dataset.back !== undefined) screen = to.closest<HTMLElement>('.screen')
  }, { passive: true })
  document.addEventListener('touchmove', (e) => {
    const shift = swipe.move(e.touches[0].clientX, e.touches[0].clientY)
    if (!swipe.swiping) return
    if (e.cancelable) e.preventDefault()
    if (screen) screen.style.transform = `translateX(${shift}px)`
  }, { passive: false })
  document.addEventListener('touchend', () => {
    const back = swipe.end()
    rest()
    if (back) target()?.click()
  })
  document.addEventListener('touchcancel', () => { swipe.cancel(); rest() })
}
