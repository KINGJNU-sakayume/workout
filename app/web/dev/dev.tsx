// 그림과 비교하는 화면. `npm run build -- --dev` 뒤 dist-dev/index.html#이름 을 연다.
// 숫자는 모두 그림에 있는 지어낸 숫자다.
import { withCardio } from '../src/domain/cardio.ts'
import type { AppState, DoneExercise, Plan, RecordFile } from '../src/domain/types.ts'
import {
  addMemo, completeSet, finish, finishTimer, goTo, needsWeight, nextSet, pauseTimer, setNumbers, skipRest, settleTimer, start, startCardio, startRun, startTimer, type Active,
} from '../src/domain/workout.ts'
import { mount } from '../src/main.tsx'
import type { HubNative, Native, WatchNative, WatchStatus } from '../src/native.ts'
import seedFile from '../src/seed.json'

const [scene, live] = decodeURIComponent(location.hash.slice(1)).split(',')
const seed = withCardio(seedFile as AppState)
const opened = Date.now()
const at = (clock: string, date = '2026-12-23') => new Date(`${date}T${clock}+09:00`)
let clock = at(scene === 'settings-connected' ? '21:40:00' : '19:12:42')
const now = () => new Date(clock.getTime() + (live === 'live' ? Date.now() - opened : 0))
let count = 0
const newId = () => `dev-${++count}`
const [upper, lower] = seed.routines

const weights = [16, 40, 30, 45, 45]
const plan: Plan = {
  id: 'plan-1', routineId: lower.id, approvedAt: at('09:00:00').toISOString(), routineExerciseIds: lower.items.map((i) => i.exerciseId),
  exercises: lower.items.map((item, i) => ({
    exerciseId: item.exerciseId, sets: Array.from({ length: item.sets }, () => ({ weight: weights[i], reps: item.reps })),
    ...(i === 1 ? { rule: { set: 2, below: 8, weight: 35, reps: 10 } } : {}),
    ...(i === 1 && scene.startsWith('past-memo') ? { note: '발끝을 살짝 바깥으로 두고, 다 펴기 직전에 멈춰 보세요. 오늘은 무게를 그대로 뒀어요. 또 당기면 멈추고 메모를 남겨 주세요.' } : {}),
  })),
}
const done = (exerciseId: string, weight: number | null, reps: number[]): DoneExercise => {
  const { name, load } = seed.exercises.find((e) => e.id === exerciseId)!
  return { exerciseId, name, load, sets: reps.map((r) => ({ id: newId(), weight, reps: r })) }
}
const record = (date: string, values: Partial<RecordFile>): RecordFile => ({
  id: newId(), kind: 'routine', date, startedAt: at('19:00:00', date).toISOString(), endedAt: at('19:48:00', date).toISOString(),
  gym: seed.gym, exercises: [], memos: [], ...values,
})
const pain = '다 펼 때 오른쪽 무릎 앞쪽이 당겨요. 발 위치가 문제인가요?'
const records = [
  record('2026-12-16', {
    routineId: lower.id, routineName: lower.name, exercises: [done('leg-extension', 40, [10, 10, 9])],
    memos: scene.startsWith('past-memo') ? [{ id: 'm', exerciseId: 'leg-extension', name: '레그 익스텐션', afterSet: 3, weight: 40, reps: 9, text: pain }] : [],
  }),
  record('2026-12-19', { routineId: upper.id, routineName: upper.name, exercises: [done('push-up', null, [12, 10, 9])] }),
  record('2026-12-22', { kind: 'run' }),
]
const state: AppState = { ...seed, plans: [plan], schedule: { ...seed.schedule, nextSlotId: 'slot-3' } }

/** 다음 세트를 마친다. 쉬는 시간은 90초 중 72초가 남게 둔다. */
function complete(a: Active, reps?: number, weight?: number): Active {
  const set = a.exercises[a.current].sets[nextSet(a.exercises[a.current])]
  const needed = needsWeight(a.exercises[a.current], set) ? 20 : set.weight
  const numbers = { weight: weight ?? needed, reps: reps ?? set.reps }
  return completeSet(setNumbers(a, set.id, numbers), set.id, now().getTime() - 18_000)
}
const begin = (routineId = lower.id, seconds = 762) =>
  start(state, routineId, records, new Date(now().getTime() - seconds * 1000), newId)
const squats = (a: Active) => complete(complete(complete(a)))
const lastReps = [[], [12, 7, 10], [12, 12, 11], [15, 15], [15, 14]]
function all(): Active {
  let a = squats(begin(lower.id, 48 * 60))
  for (const [i, reps] of lastReps.entries()) for (const r of reps) a = complete(a, r, i === 1 && r === 10 ? 35 : undefined)
  return skipRest(a)
}
const withMemos = (a: Active) => addMemo(goTo(addMemo(goTo(a, 1), pain, newId), 0), '다음엔 18kg로 올려도 될 것 같아요.', newId)

const jog = (date: string, speed: number, minutes: number) => record(date, { kind: 'run', routineId: undefined, routineName: undefined,
  exercises: [{ exerciseId: 'indoor-run', name: '실내 달리기', load: 'cardio', sets: [{ id: newId(), weight: null, reps: minutes * 60, speed }] }] })
function withWarmup(first = false): void {
  const items = lower.items.map((item, i) => ({ ...item, weight: weights[i] }))
  const cardio = (exerciseId: string, reps: number, more = {}) => ({ exerciseId, sets: 1, reps, weight: null, rest: 0, ...more })
  state.routines = state.routines.map((r) => (r.id === lower.id ? { ...r, items: [cardio('cycle', 300), ...items, cardio('incline-walk', 1200, first ? {} : { incline: 10, speed: 5 })] } : r))
  records.push(record('2026-12-17', { routineId: lower.id, routineName: lower.name, exercises: [
    { exerciseId: 'cycle', name: '사이클', load: 'cardio', sets: [{ id: newId(), weight: null, reps: 300, distance: 2 }] },
    ...(first ? [] : [{ exerciseId: 'incline-walk', name: '인클라인 걷기', load: 'cardio' as const, sets: [{ id: newId(), weight: null, reps: 1200, incline: 10, speed: 5 }] }]),
  ] }))
}

let active: Active | null = null
let options: Parameters<typeof mount>[3] = {}
/** 열린 뒤 차례로 누를 버튼의 글이나 이름. */
let presses: string[] = []
let broken = ''
let photo: 'saved' | 'denied' = 'saved'
const first = () => complete(squats(begin()))
const adjusted = () => complete(first(), 7)

switch (scene) {
  case 'rest': state.schedule = { ...state.schedule, overrides: { '2026-12-23': { kind: 'rest' } } }; break
  case 'run-today': case 'run-done': case 'run-none': case 'rest-run': case 'cardio-run': case 'run-history': {
    records.length = 0
    const runs: [string, number, number][] = [['11-20', 8, 28], ['11-24', 7.6, 30], ['11-28', 8, 30], ['12-02', 8.4, 30], ['12-07', 8, 30], ['12-11', 9, 30], ['12-15', 9.2, 30], ['12-22', 9.4, 32]]
    if (scene === 'run-done' || scene === 'run-history') runs.push(['12-23', 9.45, 33])
    if (scene !== 'run-none') for (const [day, speed, minutes] of runs) records.push(jog(`2026-${day}`, speed, minutes))
    if (scene === 'run-history') records.at(-1)!.memos = [{ id: 'm', exerciseId: 'indoor-run', name: '실내 달리기', afterSet: 1, weight: null, reps: null, text: '마지막 5분은 조금 빨랐다.' }]
    state.schedule = { ...state.schedule, nextSlotId: 'slot-2', countedRecordIds: records.map((r) => r.id), ...(scene === 'rest-run' && { overrides: { '2026-12-23': { kind: 'rest' } } }) }
    break
  }
  case 'cardio-incline': case 'cardio-ready': case 'cardio-first': case 'cardio-going': case 'cardio-paused': case 'cardio-going-edit': case 'cardio-order': case 'cardio-distance': case 'cardio-last': case 'cardio-share': case 'cardio-finished': {
    // 근력운동 앞에 사이클, 뒤에 인클라인 걷기.
    withWarmup(scene === 'cardio-first')
    const distance = scene === 'cardio-distance'
    clock = at('19:12:42')
    active = begin(lower.id, distance ? 312 : scene === 'cardio-going' || scene === 'cardio-paused' ? 3082 : 2890)
    const [cycle] = active.exercises[0].sets
    active = finishTimer(startTimer(active, cycle.id, now().getTime() - 315_000), now().getTime() - 12_000)
    if (distance) break
    active = { ...active, exercises: active.exercises.map((e, i) => (i === 0 ? { ...e, sets: [{ ...e.sets[0], distance: 2 }] } : e)), current: 1 }
    active = squats(active)
    for (const [i, reps] of lastReps.entries()) for (const r of reps) active = complete(active, r, i === 1 && r === 10 ? 35 : undefined)
    active = skipRest(active)
    const walk = active.exercises[6].sets[0]
    if (scene === 'cardio-incline' || scene === 'cardio-first') break
    active = startTimer(active, walk.id, now().getTime() - (scene === 'cardio-ready' ? 500 : 195_000))
    if (scene === 'cardio-paused') active = pauseTimer(active, now().getTime() - 60_000)
    if (scene === 'cardio-going-edit') presses = ['고치기']
    if (scene === 'cardio-order') options = { opened: 'order' }
    if (scene === 'cardio-share') {
      const record = finish({ ...active, startedAt: new Date(now().getTime() - 74 * 60_000).toISOString() }, now())!
      record.exercises.at(-1)!.sets[0].reps = 1200
      options = { summary: record }
      active = null
    }
    if (scene === 'cardio-finished') { records.push(finish(active!, now())!); active = null }
    break
  }
  case 'no-weight': case 'no-weight-set': {
    // 첫 운동만 무게가 있고 나머지는 처음 하는 운동이다.
    clock = at('19:08:10')
    state.plans = [{ ...plan, exercises: plan.exercises.slice(0, 1) }]
    records.shift()
    active = skipRest(squats(begin(lower.id, 490)))
    if (scene === 'no-weight-set') active = setNumbers(active, active.exercises[1].sets[0].id, { weight: 40, reps: 12 })
    break
  }
  case 'goal': case 'goal-many': case 'goal-edit': case 'goal-add': case 'goal-going': case 'goal-paused': case 'goal-going-edit': case 'goal-over': case 'goal-done': case 'goal-history': {
    // 5분 걷기, 20분 달리기, 5분 걷기.
    clock = at('19:12:42')
    records.length = 0
    records.push({ ...jog('2026-12-08', 6, 35), exercises: [{ exerciseId: 'indoor-run', name: '실내 달리기', load: 'cardio', sets: [{ id: newId(), name: '걷기', weight: null, reps: 300, speed: 5 }, { id: newId(), name: '달리기', weight: null, reps: 1800, speed: 8 }] }] })
    const section = (name: string, minutes: number, speed: number) => ({ name, weight: null, reps: minutes * 60, speed })
    const run = scene === 'goal-many' ? Array.from({ length: 6 }, () => [section('걷기', 2, 5), section('달리기', 3, 9)]).flat() : [section('달리기', 20, 8)]
    state.runPlans = [{ id: 'goal', approvedAt: at('09:00:00').toISOString(), sets: [section('걷기', 5, 5), ...run, section('걷기', 5, 5)], note: '지난번보다 달리는 시간을 5분 늘렸어요.' }]
    state.schedule = { ...state.schedule, overrides: { '2026-12-23': { kind: 'run' } }, countedRecordIds: records.map((r) => r.id) }
    if (scene === 'goal' || scene === 'goal-many') break
    const before = scene === 'goal-edit' || scene === 'goal-add'
    const beganAt = now().getTime() - 758_000
    active = startRun(state, records, new Date(before ? now().getTime() - 12_000 : beganAt), newId, '러닝')!
    if (scene === 'goal-edit') presses = ['줄 2']
    if (scene === 'goal-add') presses = ['한 구간 더']
    if (before) break
    active = settleTimer(startTimer(active, active.exercises[0].sets[0].id, beganAt - 3000), now().getTime())
    if (scene === 'goal-paused') active = pauseTimer(active, now().getTime())
    if (scene === 'goal-going-edit') presses = ['줄 2']
    if (scene === 'goal-over') active = finishTimer(active, now().getTime())
    if (scene === 'goal-done' || scene === 'goal-history') {
      records.push(finish(settleTimer(active, now().getTime() + 3_600_000), new Date(beganAt + 1_800_000))!)
      active = null
      state.usedPlanIds = [...state.usedPlanIds, 'goal']
      if (scene === 'goal-history') options = { tab: 'calendar', page: { at: 'day', date: '2026-12-23' } }
    }
    break
  }
  case 'preset': case 'preset-run': case 'preset-run-item': case 'preset-run-edit': case 'preset-run-gone': case 'preset-run-none': case 'preset-solo': case 'preset-solo-item': case 'preset-today': {
    const walk = { name: '걷기', weight: null, reps: 300, speed: 3 }
    if (scene !== 'preset-run-none') state.runSections = [{ id: 'a', ...walk }, { id: 'b', name: '달리기', weight: null, reps: 1200, speed: 8.5 }, { id: 'c', ...walk }]
    state.soloNumbers = { 'incline-walk': { weight: null, reps: 3600, incline: 5, speed: 5 } }
    records.length = 0
    records.push(jog('2026-12-08', 8, 35))
    if (scene === 'preset-today') { state.schedule = { ...state.schedule, overrides: { '2026-12-23': { kind: 'run' } }, countedRecordIds: records.map((r) => r.id) }; break }
    options = { tab: 'routines', ...(scene !== 'preset' && { page: { at: scene.startsWith('preset-solo') ? 'solo-preset' : 'run-preset' } }) }
    if (scene === 'preset-run-item') presses = ['달리기8.5km/h, 20분']
    if (scene === 'preset-run-edit') presses = ['편집']
    if (scene === 'preset-run-gone') presses = ['편집', '달리기 빼기']
    if (scene === 'preset-solo-item') presses = ['인클라인 걷기5%, 5.0km/h, 60분']
    break
  }
  case 'solo': case 'solo-open': case 'solo-done': case 'solo-rest': case 'solo-run': case 'solo-first': case 'solo-work': case 'solo-over': case 'solo-manual': case 'solo-calendar': case 'solo-history': {
    clock = at('08:40:00')
    const add = (date: string, hour: string, values: Partial<RecordFile>) => records.push({ ...record(date, values), startedAt: at(hour, date).toISOString(), endedAt: at(hour.replace(/^(..):00/, '$1:50'), date).toISOString() })
    const walk = (date: string) => add(date, '09:00:00', { kind: 'cardio', exercises: [{ exerciseId: 'incline-walk', name: '인클라인 걷기', load: 'cardio', sets: [{ id: newId(), weight: null, reps: 3600, incline: 6, speed: 4.5 }] }] })
    const names = ['체스트프레스', '랫풀다운', '숄더프레스', '덤벨 컬']
    state.exercises = [...state.exercises, ...names.map((name, i) => ({ id: `u${i}`, name, part: '등', load: 'weight' as const, step: 5 })), { id: 'hold', name: '플랭크', part: '복근', load: 'time' as const, step: 0 }]
    state.routines = state.routines.map((r) => (r.id === upper.id ? { ...r, items: [
      ...names.map((_, i) => ({ exerciseId: `u${i}`, sets: 3, reps: i ? 12 : 10, weight: [35, 30, 15, 8][i], rest: 90 })),
      { exerciseId: 'hold', sets: 3, reps: 40, weight: null, rest: 60 }, { exerciseId: 'incline-walk', sets: 1, reps: 1200, weight: null, rest: 0, incline: 6, speed: 4.5 },
    ] } : { ...r, items: r.items.slice(0, 3).map((item, i) => ({ ...item, weight: weights[i], sets: 3 })) }))
    state.plans = []
    records.length = 0
    if (scene !== 'solo-first') walk('2026-12-21')
    if (scene === 'solo-done') walk('2026-12-23')
    if (scene === 'solo-open') presses = ['따로 하는 유산소, 인클라인 걷기, 바꾸기']
    if (scene === 'solo-calendar') { options = { tab: 'calendar' }; for (const d of ['13', '14', '16', '18', '19']) walk(`2026-12-${d}`) }
    if (scene === 'solo-history') { options = { tab: 'calendar', page: { at: 'day', date: '2026-12-14' } }; walk('2026-12-14'); Object.assign(records.at(-1)!.exercises[0].sets[0], { speed: 5, legs: [{ seconds: 2400, incline: 6, speed: 4.5 }] }) }
    for (const [routine, days] of [[upper, ['14', '19', '22']], [lower, ['12', '16', '21']]] as const) for (const d of days) add(`2026-12-${d}`, '19:00:00', { routineId: routine.id, routineName: routine.name, exercises: [done('push-up', null, [10])] })
    if (scene === 'solo-run' || scene === 'solo-rest') add(scene === 'solo-run' ? '2026-12-08' : '2026-12-20', '19:00:00', { kind: 'run' })
    if (scene === 'solo-run') records.at(-1)!.endedAt = at('19:35:00', '2026-12-08').toISOString()
    const plan = scene === 'solo-rest' ? { kind: 'rest' as const } : scene === 'solo-run' ? { kind: 'run' as const } : { kind: 'routine' as const, routineId: upper.id }
    state.schedule = { ...state.schedule, overrides: { '2026-12-23': plan }, countedRecordIds: records.map((r) => r.id) }
    if (scene === 'solo-work' || scene === 'solo-over' || scene === 'solo-manual') {
      active = startCardio(state, records, new Date(now().getTime() - 60_000), newId, '유산소', 'cardio', 'incline-walk')!
      const { id } = active.exercises[0].sets[0]
      if (scene !== 'solo-work') active = startTimer(active, id, now().getTime() - 3_602_000)
      if (scene === 'solo-manual') active = finishTimer(active, now().getTime() - 600_000)
    }
    break
  }
  case 'none': state.routines = []; break
  case 'finished': records.push(finish(all(), now())!); break
  case 'unset': state.plans = []; records.length = 0; break
  case 'work': active = skipRest(squats(begin())); break
  case 'adjusted': clock = at('19:14:06'); active = complete(complete(squats(begin(lower.id, 846))), 7); break
  case 'bodyweight': {
    clock = at('19:38:40')
    active = begin(upper.id, 2320)
    for (let i = 0; i < 13; i++) active = complete(active)
    active = skipRest(active)
    break
  }
  case 'rest-big': case 'rest-edit': {
    clock = at('19:14:06')
    active = complete(squats(begin(lower.id, 846)), 8, 45)
    if (scene === 'rest-edit') { active = setNumbers(active, active.exercises[1].sets[1].id, { weight: 40, reps: 10 }); presses = ['줄 2'] }
    break
  }
  case 'rest-edit-cardio': {
    withWarmup()
    active = skipRest(squats(goTo(begin(), 1)))
    active = complete(goTo(active, 2), 12)
    active = goTo(active, 6)
    presses = ['줄 1']
    break
  }
  case 'hold-start': case 'hold-going': case 'hold-rest': {
    state.exercises = [...state.exercises, { id: 'hold', name: '플랭크', part: '복근', load: 'time', step: 0 }]
    state.routines = state.routines.map((r) => (r.id === upper.id ? { ...r, items: [...r.items, { exerciseId: 'hold', sets: 3, reps: 30, weight: null, rest: 60 }] } : r))
    records.push(record('2026-12-19', { routineId: upper.id, routineName: upper.name, exercises: [{ exerciseId: 'hold', name: '플랭크', load: 'time', sets: [30, 30, 30].map((reps) => ({ id: newId(), weight: null, reps })) }] }))
    clock = at('19:52:40')
    active = begin(upper.id, 3160)
    const last = active.exercises.length - 1
    while (active.current < last) active = complete(active)
    active = skipRest(active)
    const { id } = active.exercises[last].sets[0]
    if (scene === 'hold-going') active = startTimer(active, id, now().getTime() - 17_000)
    if (scene === 'hold-rest') active = finishTimer(startTimer(active, id, now().getTime() - 38_000), now().getTime())
    break
  }
  case 'save-fail': active = first(); broken = 'write'; break
  case 'watch-lost': case 'watch-ended': active = complete(first()); break
  case 'all-done': active = all(); break
  case 'order': active = first(); options = { opened: 'order' }; break
  case 'moved': active = goTo(skipRest(first()), 3); options = { opened: 'order' }; break
  case 'jumped': active = goTo(skipRest(first()), 3); break
  case 'end': active = first(); options = { opened: 'end' }; break
  case 'end-empty': active = begin(); options = { opened: 'end' }; break
  case 'memo': case 'memo-fail': active = adjusted(); options = { opened: 'memo' }; broken = scene === 'memo-fail' ? 'write' : ''; break
  case 'past-memo': active = adjusted(); break
  case 'past-memo-open': active = skipRest(squats(begin())); break
  case 'summary': options = { summary: finish(withMemos(all()), now())! }; break
  case 'denied': photo = 'denied'; options = { summary: finish(withMemos(all()), now())! }; break
  case 'share-full': case 'share-full-many': {
    const walk = (exerciseId: string, name: string, minutes: number, more: object): DoneExercise => ({ exerciseId, name, load: 'cardio', sets: [{ id: newId(), weight: null, reps: minutes * 60, ...more }] })
    const lift = (name: string, weight: number | null, reps: number[], load: DoneExercise['load'] = 'weight'): DoneExercise => ({ exerciseId: name, name, load, sets: reps.map((r) => ({ id: newId(), weight, reps: r })) })
    const [cycle, incline, plank] = [walk('cycle', '사이클', 5, { distance: 2 }), walk('incline-walk', '인클라인 걷기', 20, { incline: 10, speed: 5 }), lift('플랭크', null, [30, 30, 30], 'time')]
    const press = lift('레그 프레스', 40, [8, 10, 10])
    press.sets[0].weight = 45
    options = { summary: record('2026-12-23', scene === 'share-full' ? { routineName: '하체', exercises: [
      cycle, lift('고블릿 스쿼트', 16, [12, 12, 12]), press, lift('라잉 레그컬', 30, [12, 12, 11]), lift('힙 어브덕션', 45, [15, 15]), plank, incline,
    ] } : { routineName: '상체', exercises: [
      cycle, lift('체스트 프레스', 30, [12, 12, 10]), lift('인클라인 벤치프레스', 25, [10, 10, 9]), lift('랫풀다운', 35, [12, 12, 12]), lift('어시스트 풀업', 20, [8, 8, 7], 'assist'),
      lift('시티드 로우', 30, [12, 12, 12]), lift('숄더 프레스', 15, [12, 10, 10]), lift('사이드 레터럴 레이즈', 5, [15, 15, 13]), lift('케이블 푸쉬다운', 15, [12, 12, 12]), plank, incline,
    ] }) }
    break
  }
  case 'share-many': options = { summary: record('2026-12-23', {
    routineName: '가슴과 어깨, 팔', memos: [],
    exercises: [
      done('push-up', null, [20, 15, 12, 10]), done('assisted-pull-up', 25, [8, 8, 7]), done('bench-press', 102.5, [10, 10, 9, 8, 6]),
      done('goblet-squat', 16, [12]), done('leg-extension', 40, [12, 12, 12]), done('hip-abduction', 45, [15, 15]),
      done('romanian-deadlift', 80, [8, 8, 8]), done('calf-raise', null, [15, 15]),
    ],
  }) }; break
}

/** 그림에 있는 루틴의 기본 숫자. */
const numbered = () => { state.routines = state.routines.map((r) => (r === lower ? { ...r, items: r.items.map((item, i) => ({ ...item, weight: weights[i] })) } : r)) }
const tabs: Record<string, [typeof options, string[]?]> = {
  calendar: [{ tab: 'calendar' }],
  'calendar-rest': [{ tab: 'calendar', selected: '2026-12-25' }, ['휴식']],
  history: [{ tab: 'calendar', page: { at: 'day', date: '2026-12-23' } }],
  routines: [{ tab: 'routines' }],
  cycle: [{ page: { at: 'order' } }],
  'cycle-add': [{ page: { at: 'order' } }, ['순서에 추가']],
  weekly: [{ page: { at: 'order' } }, ['요일마다', '수하체']],
  routine: [{ page: { at: 'routine', id: lower.id } }],
  'routine-edit': [{ page: { at: 'routine', id: lower.id } }, ['편집']],
  'routine-removed': [{ page: { at: 'routine', id: lower.id } }, ['편집', '힙 어덕션 빼기']],
  'routine-item': [{ page: { at: 'routine', id: lower.id } }, ['레그 익스텐션40kg, 12회 3세트']],
  'routine-delete': [{ page: { at: 'routine', id: lower.id } }, ['편집', '루틴 삭제']],
  'routine-name': [{ page: { at: 'routine', id: lower.id } }, ['편집', '이름 바꾸기']],
  'new-routine': [{ page: { at: 'new-routine' } }],
  'exercise-add': [{ page: { at: 'routine', id: lower.id } }, ['운동 추가', '덤벨 런지', '루마니안 데드리프트']],
  'exercise-new': [{ page: { at: 'routine', id: lower.id } }, ['운동 추가', '새 운동 만들기']],
  exercises: [{ page: { at: 'exercises' } }, ['하체']],
  'exercise-edit': [{ page: { at: 'exercises' } }, ['하체', '레그 익스텐션']],
  'cardio-routine': [{ page: { at: 'routine', id: lower.id } }, ['인클라인 걷기10%, 5.0km/h, 20분']],
  'cardio-add': [{ page: { at: 'routine', id: lower.id } }, ['운동 추가', '유산소', '사이클', '인클라인 걷기']],
  'cardio-edit': [{ page: { at: 'exercises' } }, ['유산소', '인클라인 걷기']],
  link: [{ page: { at: 'exercises' } }, ['하체', '레그 익스텐션', '영상 링크youtube.com/watch?v=예시']],
  settings: [{ tab: 'settings' }],
  'settings-connected': [{ tab: 'settings' }],
  'settings-unsent': [{ tab: 'settings' }],
}
if (scene === 'run-history') options = { tab: 'calendar', page: { at: 'day', date: '2026-12-23' } }
if (scene === 'cardio-run') presses = ['운동 시작']
if (tabs[scene]) {
  numbered()
  if (scene === 'cardio-routine') withWarmup()
  options = tabs[scene][0]
  presses = tabs[scene][1] ?? []
  state.gym = '우리 동네 헬스장'
  state.exercises = state.exercises.map((e) => (e.id === 'leg-extension' ? { ...e, video: 'https://youtube.com/watch?v=예시' } : e))
  if (scene === 'history') {
    const today = finish(all(), now())!
    today.memos = withMemos(all()).memos.slice(0, 1)
    records.push(today)
  } else if (scene.startsWith('calendar')) {
    records.length = 0
    for (const [routine, days] of [[upper, [1, 5, 9, 14, 19]], [null, [2, 7, 11, 15, 22]], [lower, [3, 8, 12, 16]]] as const) {
      for (const day of days) {
        records.push(record(`2026-12-${String(day).padStart(2, '0')}`, routine
          ? { routineId: routine.id, routineName: routine.name, exercises: [done('push-up', null, [10])] } : { kind: 'run' }))
      }
    }
  }
  state.schedule = { ...state.schedule, countedRecordIds: records.map((r) => r.id) }
}

const link: Record<string, WatchStatus> = {
  'watch-lost': { reachable: false, recording: true, interrupted: false },
  'watch-ended': { reachable: true, recording: false, interrupted: true },
}
const native: Native & WatchNative & HubNative = {
  async hubOpen() {
    const connected = scene === 'settings-connected' || scene === 'settings-unsent'
    return { connected, sent: connected ? { at: at('21:40:00').getTime(), version: 1, print: '', recordIds: records.slice(2).map((r) => r.id) } : null }
  },
  async hubConnect() { return false },
  async hubDisconnect() {},
  async hubRequest(method) {
    if (scene === 'settings-unsent') throw new Error('연결되지 않음')
    return { status: 200, text: JSON.stringify(method === 'PUT' ? { version: 2 } : { candidates: [] }) }
  },
  async hubSent() {},
  async readAll() {
    return { state, ...(active ? { active } : {}), ...Object.fromEntries(records.map((r) => [`records/${r.id}`, r])) }
  },
  async write() { if (broken) throw new Error('자리가 없음') },
  async remove() {},
  async setAside() {},
  async askForAlarm() {},
  async renewal() { return new Date('2026-12-30T19:08:00+09:00').getTime() },
  async setAlarm(kind, endsAt, body) { console.log('알림', kind, endsAt, body) },
  async share() {},
  async savePhoto() { return photo },
  async openSettings() {},
  async startWatch(kind) { console.log('워치 시작', kind) },
  async sendWatch() {},
  onWatch(receive, status) {
    Object.assign(window, { fromWatch: receive })
    if (link[scene]) setTimeout(() => { status({ reachable: true, recording: true, interrupted: false }); status(link[scene]) })
  },
}

if (live === '이미지') presses = ['', '이미지']

void mount(native, now, seed, options).then((store) => {
  Object.assign(window, { store })
  presses.forEach((text, i) => setTimeout(() => {
    // 결과 이미지만 실제 크기로 본다.
    if (!text) return
    if (text === '이미지') return document.body.replaceChildren(Object.assign(document.querySelector('img')!.cloneNode() as HTMLElement, { style: 'width:393px;height:852px' }))
    if (text.startsWith('줄 ')) return document.querySelectorAll<HTMLElement>('.rows .row')[Number(text.slice(2)) - 1].click()
    const button = [...document.querySelectorAll('button')].find((b) => b.textContent === text || b.ariaLabel === text)
    if (button) button.click()
    else console.error('누를 버튼이 없음', text)
  }, 100 + i * 450))
  // 1세트까지 저장된 뒤 2세트가 실패한 모습.
  if (scene === 'save-fail') {
    const a = store.active!
    store.updateActive(completeSet(a, a.exercises[a.current].sets[nextSet(a.exercises[a.current])].id, now().getTime() - 18_000))
  }
})
