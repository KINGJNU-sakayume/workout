// 아무 순서로 누르고, 저장이 실패하고, 아무 때나 꺼져도 지켜야 하는 것. 숫자는 모두 지어낸 것이다.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { addSlot, moveSlot, removeSlot } from '../../../packages/schedule/src/schedule.ts'
import { addDays, dayChoices, monthDays } from '../src/domain/calendar.ts'
import { addExercises, addRoutine, moveItem, putExercise, removeItem, removeRoutine, setItem, setWeekday } from '../src/domain/edit.ts'
import { historyRows, historyStats } from '../src/domain/history.ts'
import { describe, todayExercises } from '../src/domain/numbers.ts'
import { runStats } from '../src/domain/run.ts'
import { choices, planName, restView, same, todayView } from '../src/domain/today.ts'
import { nextText } from '../src/domain/text.ts'
import { isCompleted, isTimed, type AppState } from '../src/domain/types.ts'
import {
  addSet, beginNow, cancelTimer, changeRest, changeTimer, completeSet, finishTimer, goTo, missingField, needsWeight, nextSet, removeSet, setDistance, setNumbers, skipRest, startTimer, uncheckSet, undoAdjustment,
} from '../src/domain/workout.ts'
import type { Native } from '../src/native.ts'
import { Store } from '../src/store.ts'

const seed: AppState = JSON.parse(readFileSync(new URL('../src/seed.json', import.meta.url), 'utf8'))
/** 같은 씨앗이면 같은 순서로 나온다. */
function dice(n: number) {
  return () => {
    n = (n + 0x6d2b79f5) | 0
    let t = Math.imul(n ^ (n >>> 15), 1 | n)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
class Disk implements Native {
  files: Record<string, string> = {}
  allowed = Infinity
  dead = false
  /** 꺼진 앱의 저장은 끝나지 않는다. */
  private async use() {
    if (this.dead) await new Promise(() => {})
    if (this.allowed-- <= 0) throw new Error('저장 실패')
  }
  async readAll() { return Object.fromEntries(Object.entries(this.files).map(([k, v]) => [k, JSON.parse(v)])) }
  async write(name: string, value: unknown) { const text = JSON.stringify(value); await this.use(); this.files[name] = text }
  async remove(name: string) { await this.use(); delete this.files[name] }
  async setAside(name: string) { throw new Error(`앱이 쓴 파일을 앱이 읽지 못한다: ${name}`) }
  async askForAlarm() {}
  async setAlarm() {}
  async renewal() { return null }
  async share() {}
  async savePhoto() { return 'saved' as const }
  async openSettings() {}
}

const plain = (v: unknown) => JSON.parse(JSON.stringify(v))

async function play(n: number): Promise<void> {
  const random = dice(n)
  const pick = <T>(list: T[]): T => list[Math.floor(random() * list.length)]
  let clock = Date.parse('2026-12-23T10:00:00Z')
  let disk = new Disk()
  const open = () => Store.open(disk, () => new Date(clock), structuredClone(seed))
  let store = await open()
  let made = 0
  const trail: string[] = []

  const look = () => {
    const { state, records, today, active } = store
    const { schedule } = state
    const view = todayView(state, records, today)
    assert.ok(view.name, '오늘 할 것에 이름이 있다')
    const options = choices(state, records, today)
    assert.ok(view.plan.kind === 'rest' || options.some((p) => p.kind === 'rest'), '언제나 휴식을 고를 수 있다')
    assert.equal(new Set(options.map((p) => planName(state, p))).size, options.length, '고를 것이 겹치지 않는다')
    restView(state, records, today); runStats(records, today)
    const days = monthDays(state, records, today, today.slice(0, 7)).flat()
    assert.ok(days.every((d) => !d?.plan || planName(state, d.plan)), '달력의 이름이 비지 않는다')
    if (view.done) assert.ok(days.find((d) => d?.date === today)!.done.length > 0)
    assert.equal(schedule.slots.length === 0, schedule.nextSlotId === null)
    if (schedule.nextSlotId) assert.ok(schedule.slots.some((s) => s.id === schedule.nextSlotId), '다음 차례의 자리가 있다')
    for (const r of records) {
      if (isCompleted(r)) assert.ok(schedule.countedRecordIds.includes(r.id), '마친 기록은 모두 세었다')
      historyRows(r); historyStats(r)
    }
    assert.equal(new Set(records.map((r) => r.id)).size, records.length)
    for (const r of state.routines) for (const e of todayExercises(state, r.id, records, today).list) describe(e)
    if (active) {
      nextText(active)
      if (active.timer) assert.ok(active.exercises.some((e) => e.sets.some((s) => s.id === active.timer!.setId && !s.done)), '하는 중인 유산소는 마치지 않은 것이다')
      assert.ok(active.exercises[active.current])
      assert.ok(active.exercises.every((e) => e.sets.length > 0), '세트가 하나는 남는다')
      for (const e of active.exercises) for (const s of e.sets) {
        assert.ok(s.reps >= 1 && Number.isFinite(s.reps))
        if (s.done) assert.ok(!needsWeight(e, s) && !missingField(e, s), '무게나 속도 없이 마친 세트는 없다')
      }
    }
  }
  /** 저장이 모두 끝난 뒤의 모습은 다시 열어도 같다. */
  const seen = () => plain({ state: store.state, active: store.active, records: [...store.records].sort((a, b) => (a.id < b.id ? -1 : 1)) })
  const sets = () => [...(store.active?.exercises.flatMap((e) => e.sets.filter((s) => s.done)) ?? []), ...store.records.flatMap((r) => r.exercises.flatMap((e) => e.sets))].map((s) => s.id)
  const memos = () => [...(store.active?.memos ?? []), ...store.records.flatMap((r) => r.memos)].map((m) => m.id)

  const steps: Record<string, () => void | Promise<unknown>> = {
    start: () => { const { plan, done } = todayView(store.state, store.records, store.today); if (plan.kind === 'routine' && !done) store.startWorkout(plan.routineId) },
    check: () => {
      const a = store.active; if (!a) return
      const e = a.exercises[a.current], s = e.sets[nextSet(e)]
      if (s && isTimed(e.exercise.load) && (e.exercise.load === 'cardio' || random() < 0.8)) {
        const ready = missingField(e, s) && random() < 0.8 ? setNumbers(a, s.id, { weight: null, reps: s.reps, incline: 5, speed: 6 }) : a
        store.updateActive(a.timer?.setId === s.id ? pick([finishTimer(a, clock), changeTimer(a, pick([-60, -10, 10, 60]), clock), cancelTimer(a, clock), beginNow(a, clock)]) : startTimer(ready, s.id, clock))
      } else if (s) store.updateActive(completeSet(needsWeight(e, s) && random() < 0.8 ? setNumbers(a, s.id, { weight: 20, reps: s.reps }) : a, s.id, clock))
    },
    uncheck: () => { const a = store.active; const s = a?.exercises.flatMap((e) => e.sets).filter((x) => x.done); if (a && s?.length) store.updateActive(uncheckSet(a, pick(s).id)) },
    jump: () => { const a = store.active; if (a) store.updateActive(goTo(a, Math.floor(random() * (a.exercises.length + 1)))) },
    numbers: () => { const a = store.active; if (a) store.updateActive(setNumbers(a, pick(pick(a.exercises).sets).id, { weight: pick([0, 5, 22.5]), reps: pick([0, 1, 12]) })) },
    more: () => { const a = store.active; if (a) store.updateActive(random() < 0.5 ? addSet(a, a.current, () => `more-${++made}`) : removeSet(a, pick(pick(a.exercises).sets).id)) },
    rest: () => { const a = store.active; if (a) store.updateActive(pick([changeRest(a, -10, clock), changeRest(a, 10, clock), skipRest(a), undoAdjustment(a)])) },
    memo: () => store.saveMemo(pick(['메모', ' ', '아픔'])),
    finish: () => store.finishWorkout(),
    choose: () => { if (!store.active) store.changeToday(pick(choices(store.state, store.records, store.today))) },
    ahead: () => {
      if (store.active) return
      const date = addDays(store.today, 1 + Math.floor(random() * 7)), plan = pick(dayChoices(store.state))
      store.changeDay(date, plan)
      const day = monthDays(store.state, store.records, store.today, date.slice(0, 7)).flat().find((d) => d?.date === date)!
      assert.ok(same(day.plan!, plan), '달력에서 고른 것이 그날에 보인다')
    },
    run: () => { if (!store.active && todayView(store.state, store.records, store.today).plan.kind === 'run') store.startRun() },
    settle: () => store.settleTimer(),
    distance: () => { const a = store.active; const e = a?.exercises[a.current]; if (a && e?.exercise.fields?.includes('distance') && e.sets[0].done) store.updateActive(setDistance(a, e.sets[0].id, pick([null, 1.5]))) },
    edit: () => {
      if (store.active) return
      const id = `new-${++made}`
      const { routines, exercises, schedule } = store.state
      const routine = pick(routines), exercise = pick(exercises)
      store.edit(pick<(s: AppState) => AppState>([
        (s) => (exercise.load === 'cardio' ? s : putExercise(s, { ...exercise, load: pick(['weight', 'assist', 'bodyweight', 'time']) })),
        (s) => ({ ...s, schedule: { ...s.schedule, mode: pick(['cycle', 'weekly']) } }),
        (s) => setWeekday(s, Math.floor(random() * 7), pick(dayChoices(s))),
        (s) => ({ ...s, schedule: addSlot(s.schedule, { id, activity: { kind: 'run' } }) }),
        (s) => ({ ...s, schedule: addSlot(s.schedule, { id, activity: { kind: 'rest' } }) }),
        ...(schedule.slots.length ? [
          (s: AppState) => ({ ...s, schedule: removeSlot(s.schedule, pick(schedule.slots).id) }),
          (s: AppState) => ({ ...s, schedule: moveSlot(s.schedule, pick(schedule.slots).id, 0) }),
        ] : []),
        (s) => addRoutine(s, store.records, { id, name: `이름${made}`, exerciseIds: [exercise.id], slotId: `slot-${id}` }),
        ...(routine ? [
          (s: AppState) => (s.routines.length > 1 ? removeRoutine(s, routine.id) : s),
          (s: AppState) => addExercises(s, store.records, routine.id, [exercise.id]),
          (s: AppState) => (routine.items.length ? moveItem(s, routine.id, routine.items[0].exerciseId, 1) : s),
          (s: AppState) => (routine.items.length ? removeItem(s, routine.id, routine.items[0].exerciseId) : s),
          (s: AppState) => (routine.items.length ? setItem(s, routine.id, routine.items[0].exerciseId, { sets: pick([0, 2, 5]), weight: pick([0, 15]) }) : s),
        ] : []),
      ]))
    },
    wait: () => { clock += pick([30_000, 100_000, 3 * 3_600_000, 26 * 3_600_000]) },
    fail: () => { disk.allowed = Math.floor(random() * 3) },
  }
  const often = ['check', 'check', 'check', 'check', 'start', 'start', 'finish', 'choose', 'run', ...Object.keys(steps)]

  try {
    for (let i = 0; i < 70; i++) {
      clock += 1000
      const step = pick(often)
      trail.push(step)
      await steps[step]()
      look()
      if (random() < 0.25) {
        disk.allowed = Infinity
        await store.retry()
        assert.equal(store.unsaved.size, 0)
        const [did, wrote] = [sets(), memos()]
        if (random() < 0.5) {
          // 저장하는 도중에 꺼진다. 이미 저장한 세트와 메모는 남아 있어야 한다.
          disk.allowed = Math.floor(random() * 4)
          const last = pick(['finish', 'settle', 'choose', 'run'])
          trail.push(`${last} 꺼짐`)
          await Promise.race([steps[last](), store.retry()])
          disk.dead = true
          const files = disk.files
          disk = new Disk(); disk.files = { ...files }
          store = await open()
          await store.retry()
          for (const id of did) assert.ok(sets().includes(id), '체크한 세트가 남아 있다')
          for (const id of wrote) assert.ok(memos().includes(id), '저장한 메모가 남아 있다')
        } else {
          // 하던 유산소의 시간이 지났으면 열 때 마친 것이 된다.
          store.settleTimer()
          await store.retry()
          const settled = seen()
          trail.push('다시 켬')
          store = await open()
          assert.deepEqual(seen(), settled)
        }
        look()
      }
    }
  } catch (e) {
    throw new Error(`씨앗 ${n}: ${trail.slice(-12).join(' > ')}\n${(e as Error).stack}`)
  } finally {
    disk.allowed = Infinity
    await store.retry()
  }
}

test('아무렇게나 쓰고 아무 때나 꺼져도 기록과 차례가 맞는다', async () => {
  const count = Number(process.env.SEEDS ?? 150)
  const failed: string[] = []
  for (let n = 1; n <= count; n++) await play(n).catch((e: Error) => failed.push(e.message))
  assert.equal(failed.length, 0, `${failed.length}개 실패\n${failed.slice(0, 4).join('\n\n')}`)
})
