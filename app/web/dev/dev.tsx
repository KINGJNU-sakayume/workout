// 그림과 비교하는 화면. `npm run build -- --dev` 뒤 dist-dev/index.html#이름 을 연다.
// 숫자는 모두 그림에 있는 지어낸 숫자다.
import type { AppState, DoneExercise, Plan, RecordFile } from '../src/domain/types.ts'
import {
  addMemo, completeSet, finish, goTo, needsWeight, nextSet, setNumbers, skipRest, start, type Active,
} from '../src/domain/workout.ts'
import { mount } from '../src/main.tsx'
import type { Native } from '../src/native.ts'
import seedFile from '../src/seed.json'

const [scene, live] = location.hash.slice(1).split(',')
const seed = seedFile as AppState
const opened = Date.now()
const at = (clock: string, date = '2026-12-23') => new Date(`${date}T${clock}+09:00`)
let clock = at('19:12:42')
const now = () => new Date(clock.getTime() + (live ? Date.now() - opened : 0))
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

let active: Active | null = null
let options: Parameters<typeof mount>[3] = {}
let broken = ''
let photo: 'saved' | 'denied' = 'saved'
const first = () => complete(squats(begin()))
const adjusted = () => complete(first(), 7)

switch (scene) {
  case 'rest': state.schedule = { ...state.schedule, overrides: { '2026-12-23': { kind: 'rest' } } }; break
  case 'run-ask': case 'run-asked':
    state.schedule = { ...state.schedule, nextSlotId: 'slot-2', countedRecordIds: records.map((r) => r.id) }; break
  case 'no-weight': case 'no-weight-set': {
    // 첫 운동만 무게가 있고 나머지는 처음 하는 운동이다.
    clock = at('19:08:10')
    state.plans = [{ ...plan, exercises: plan.exercises.slice(0, 1) }]
    records.shift()
    active = skipRest(squats(begin(lower.id, 490)))
    if (scene === 'no-weight-set') active = setNumbers(active, active.exercises[1].sets[0].id, { weight: 40, reps: 12 })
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
  case 'save-fail': active = first(); broken = 'write'; break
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
  case 'share-many': options = { summary: record('2026-12-23', {
    routineName: '가슴과 어깨, 팔', memos: [],
    exercises: [
      done('push-up', null, [20, 15, 12, 10]), done('assisted-pull-up', 25, [8, 8, 7]), done('bench-press', 102.5, [10, 10, 9, 8, 6]),
      done('goblet-squat', 16, [12]), done('leg-extension', 40, [12, 12, 12]), done('hip-abduction', 45, [15, 15]),
      done('romanian-deadlift', 80, [8, 8, 8]), done('calf-raise', null, [15, 15]),
    ],
  }) }; break
}

const native: Native = {
  async readAll() {
    return { state, ...(active ? { active } : {}), ...Object.fromEntries(records.map((r) => [`records/${r.id}`, r])) }
  },
  async write() { if (broken) throw new Error('자리가 없음') },
  async remove() {},
  async setAside() {},
  async askForAlarm() {},
  async setRestAlarm(endsAt, body) { console.log('알림', endsAt, body) },
  async share() {},
  async savePhoto() { return photo },
  async openSettings() {},
}

void mount(native, now, seed, options).then((store) => {
  Object.assign(window, { store })
  // 화면이 바뀜을 듣기 시작한 뒤에 누른다.
  if (scene === 'run-asked') setTimeout(() => store.markRunDone(), 100)
  // 1세트까지 저장된 뒤 2세트가 실패한 모습.
  if (scene === 'save-fail') {
    const a = store.active!
    store.updateActive(completeSet(a, a.exercises[a.current].sets[nextSet(a.exercises[a.current])].id, now().getTime() - 18_000))
  }
})
