# 3단계-1: 폰에서 오늘 운동을 끝까지 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 아이폰에서 오늘 차례인 루틴을 열어 세트를 체크하고, 쉬고, 메모하고, 요약 이미지까지 본다. 기록은 앱이 꺼져도 남는다.

**Architecture:** 아이폰 앱은 웹 화면 하나를 담는다. 화면과 규칙은 웹(TypeScript)이, 파일 저장, 알림, 공유, 사진은 Swift가 맡는다. 웹이 저장을 부탁하면 Swift가 파일에 쓴 뒤에야 성공을 답하고, 답이 없으면 화면은 `저장 안 됨`을 보여준다.

**Tech Stack:** Swift 6, SwiftUI, WKWebView, XcodeGen, TypeScript, Preact, esbuild, `node --test`

**Spec:** `docs/design/DESIGN-ROUTINES.md`(최신), `docs/design/DESIGN-ADDED.md`, `docs/design/DESIGN.md`, `docs/superpowers/specs/2026-12-22-workout-design.md`

## 범위

3단계를 둘로 나눈다. 이 계획이 끝나면 폰만으로 운동할 수 있다.

- **3-1 (이 계획):** 앱 뼈대, 저장, 오늘, 운동 중, 순서, 메모, 끝내기, 요약
- **3-2 (다음 계획):** 달력, 루틴, 운동 추가, 운동 목록, 설정. `docs/design/needed-screens-2.md`의 1~4번 그림이 여기에 필요하다

이번에 하지 않는 것: Life Hub 통신(2단계), 워치와 러닝 가져오기(4단계), `자세와 팁`(5단계). 계획을 읽어 쓰는 규칙은 만들되 받아 오는 통신은 넣지 않는다. 3-2 전까지 `달력`, `루틴`, `설정` 탭은 보이지만 제목만 있는 화면이다.

## Global Constraints

- 화면은 그림과 똑같이 만든다. 알약, 칩, 상자를 새로 더하지 않는다. 문구를 새로 짓지 않는다.
- 루틴 이름을 코드에 고정값, 열거형, 조건문으로 쓰지 않는다. 처음 넣는 이름은 `seed.json`에만 있다.
- 체크한 세트와 저장한 메모는 어떤 경우에도 사라지지 않는다.
- 남은 초가 아니라 끝나는 시각을 저장한다.
- 공개 저장소다. 테스트와 처음 값에는 지어낸 숫자만 쓰고, 처음 무게는 비워 둔다. 서명 팀 ID는 커밋하지 않는 `app/Local.xcconfig`에 둔다.
- 최소 iOS 18.0, 세로 화면만, 번들 ID `com.kingjnu.workout`, 앱 이름 `workout`.
- 글꼴 파일을 앱에 넣고 인터넷 없이 동작한다. 밖에서 받는 패키지는 `preact`, `esbuild`, `typescript` 셋뿐이고, 앱에는 `preact`만 들어간다.
- `spike/`는 4단계에서 워치 코드를 옮길 때까지 그대로 둔다.

## Review Focus

1. 세트를 체크한 직후 앱이 강제로 꺼짐: 다시 열면 하던 운동과 체크한 세트, 남은 쉬는 시간이 그대로다. (작업 1, 4)
2. 저장 공간이 없어 저장이 실패함: `저장 안 됨`이 보이고, 뒤에서 다시 시도해 성공하면 완료로 바뀐다. (작업 4, 6)
3. 운동 종료 도중 앱이 꺼짐: 기록이 두 번 생기거나 차례가 두 번 움직이지 않는다. (작업 4)
4. 저장된 파일이 깨져 읽을 수 없음: 덮어쓰지 않고 따로 남긴 뒤 앱이 열린다. (작업 1)
5. 자정을 넘겨 운동을 마침: 기록은 시작한 날에 붙고 차례는 한 번 움직인다. (작업 4)

## 파일 구조

| 파일 | 맡는 일 |
|---|---|
| `packages/WorkoutCore/Sources/WorkoutCore/DocumentStore.swift` | 이름 붙은 JSON 파일을 안전하게 쓰고 읽기 |
| `app/project.yml`, `app/Phone/PhoneApp.swift`, `WebScreen.swift` | 앱 설정, 웹 화면 |
| `app/Phone/Bridge.swift` | 웹의 부탁을 받아 저장, 알림, 공유로 넘기고 답하기 |
| `app/Phone/RestAlarm.swift`, `Sharing.swift` | 쉬는 시간 알림, 공유와 사진 저장 |
| `app/web/src/domain/` `types.ts` `numbers.ts` `workout.ts` `summary.ts` | 데이터 모양, 오늘 숫자, 진행 규칙, 요약 계산 |
| `app/web/src/seed.json` | 처음 설치할 때의 운동, 루틴, 순서 |
| `app/web/src/store.ts`, `native.ts` | 저장 순서와 다시 시도, Swift와의 약속 |
| `app/web/src/screens/`, `ui/`, `style.css` | 화면, 함께 쓰는 조각, 색과 글자 |
| `app/web/test/` | 규칙 테스트 |

---

### Task 0: 브랜치와 지금까지의 변경

- [ ] **Step 1:** `stage3-phone-app` 브랜치를 만들고 지금 변경을 셋으로 나눠 커밋한다: `docs: merge v3 design and align spec`(needed-screens 두 문서와 이 계획 포함), `docs: record watch rest test decision`, `feat: add routine order rules`.

### Task 1: 안전한 파일 저장

**Files:** Create `DocumentStore.swift`; Test `packages/WorkoutCore/Tests/WorkoutCoreTests/DocumentStoreTests.swift`

**Interfaces:** Produces

```swift
public struct DocumentStore: Sendable {
    public init(directory: URL) throws                       // 없으면 만든다
    public func write(_ json: Data, to name: String) throws  // .atomic. 이름은 [a-z0-9-/]+ 만
    public func readAll() throws -> [String: Data]           // 하위 폴더 포함, 이름 → 내용
    public func remove(_ name: String) throws                // 없어도 성공
}
```

- [ ] **Step 1: 실패하는 테스트를 쓴다**
  - `writtenDocumentIsReadByANewStore`: 쓰고 새 `DocumentStore`로 읽으면 같다. `records/a`처럼 폴더가 있는 이름도 된다
  - `failedWriteKeepsTheOldDocument`: 폴더를 읽기 전용으로 바꾸고 쓰면 던지고, 되돌린 뒤 읽으면 옛 내용이다
  - `brokenDocumentIsSetAside`: JSON이 아닌 파일은 `readAll`에서 빠지고, `<이름>.broken`에 원래 바이트가 남는다
  - `escapingNameIsRejected`: `../x`는 던진다
- [ ] **Step 2:** `swift test --package-path packages/WorkoutCore` → 컴파일 오류 확인
- [ ] **Step 3:** 구현하고 모두 통과를 확인한다
- [ ] **Step 4:** 커밋 `feat: add atomic document store`

### Task 2: 데이터와 오늘 숫자

**Files:** Create `app/web/package.json`, `tsconfig.json`(strict, noEmit, allowImportingTsExtensions), `src/domain/types.ts`, `src/domain/numbers.ts`, `src/seed.json`; Test `app/web/test/numbers.test.ts`

**Interfaces:** Consumes `packages/schedule`. Produces

```ts
type Load = 'weight' | 'assist' | 'bodyweight'
type Exercise = { id: string; name: string; part: string; load: Load; step: number; video?: string }
type RoutineItem = { exerciseId: string; sets: number; reps: number; weight: number | null; rest: number }
type Routine = { id: string; name: string; items: RoutineItem[] }
type SetNumbers = { weight: number | null; reps: number }
type Rule = { set: number; below: number; weight: number; reps: number }  // set번째에서 below회 미만이면
type Plan = { id: string; routineId: string; date?: string; approvedAt: string
  routineExerciseIds: string[]                             // 승인할 때 루틴에 있던 운동
  exercises: { exerciseId: string; sets: SetNumbers[]; rest?: number; rule?: Rule; note?: string }[] }
type Memo = { id: string; exerciseId: string; afterSet: number; weight: number | null; reps: number | null; text: string }
type DoneExercise = { exerciseId: string; name: string; load: Load; sets: (SetNumbers & { id: string })[]; note?: string }
type RecordFile = { id: string; kind: 'routine' | 'run'; routineId?: string; routineName?: string
  date: string; startedAt: string; endedAt: string; gym: string; exercises: DoneExercise[]; memos: Memo[] }
type AppState = { exercises: Exercise[]; routines: Routine[]; schedule: Schedule; plans: Plan[]; usedPlanIds: string[]; gym: string }
type TodayExercise = { exercise: Exercise; sets: SetNumbers[]; rest: number; rule?: Rule; note?: string }
function todayExercises(state: AppState, routineId: string, records: RecordFile[]): { planId?: string; list: TodayExercise[] }
function describe(e: TodayExercise): string   // '40 kg, 12회 3세트', 무게가 없거나 맨몸이면 '12회 3세트'
```

- [ ] **Step 1: 실패하는 테스트를 쓴다**
  - 숫자 순서: 계획 40kg, 지난번 35kg, 루틴 30kg이면 40. 계획을 쓴 뒤에는 35. 기록도 없으면 30
  - 같은 루틴의 계획이 둘이면 `approvedAt`이 나중인 것
  - 루틴에서 뺀 운동은 계획에 있어도 나오지 않는다. 단, 루틴에 한 번도 없던 계획의 운동은 맨 아래에 나온다. `routineExerciseIds`로 구분한다
  - 루틴에 새로 넣은 운동은 지난번 숫자, 없으면 루틴 숫자
  - `rule`이 없는 계획의 운동은 `rule`이 없다
  - `describe` 세 경우
  - `seed.json`: 루틴 둘, 순서는 루틴1 → 러닝 → 루틴2, 모든 `weight`가 null, 모든 `exerciseId`가 목록에 있다
- [ ] **Step 2:** `npm test` 실패 확인 → 구현 → 통과. `npx tsc --noEmit` 통과. `packages/schedule`도 이 설정으로 함께 검사한다
- [ ] **Step 3:** 커밋 `feat: add app data and today numbers`

`seed.json`의 운동은 그림에 나온 것만 넣는다(`02`, `08`, `46`, `48`). 횟수와 세트는 그림 값, 쉬는 시간은 90.

### Task 3: 운동 진행 규칙

**Files:** Create `app/web/src/domain/workout.ts`, `summary.ts`; Test `app/web/test/workout.test.ts`, `summary.test.ts`

**Interfaces:** Produces

```ts
type ActiveSet = SetNumbers & { id: string; done: boolean }
type ActiveExercise = { exercise: Exercise; sets: ActiveSet[]; rest: number; rule?: Rule; note?: string }
type Rest = { setId: string; endsAt: number; total: number }      // endsAt은 1970년 기준 밀리초
type Adjustment = { exerciseId: string; bySetId: string; before: ActiveSet[]; text: string }
type Active = { id: string; planId?: string; routineId: string; routineName: string; date: string; startedAt: string
  gym: string; exercises: ActiveExercise[]; current: number; memos: Memo[]; rest?: Rest; adjustment?: Adjustment }
function start(state, routineId, records, now: Date, newId: () => string): Active
function completeSet(a: Active, setId: string, now: number): Active
function uncheckSet(a: Active, setId: string): Active
function setNumbers(a: Active, setId: string, n: SetNumbers): Active
function undoAdjustment(a: Active): Active
function goTo(a: Active, index: number): Active
function changeRest(a: Active, seconds: number, now: number): Active   // ±10
function skipRest(a: Active): Active
function addMemo(a: Active, text: string, newId: () => string): Active
function finish(a: Active, now: Date): RecordFile | null               // 세트도 메모도 없으면 null
function summary(r: RecordFile): { minutes: number; sets: number; volume: number; rows: { name: string; blocks: { text: string; width: number }[] }[] }
```

- [ ] **Step 1: 실패하는 테스트를 쓴다**
  - 완료하면 `rest.endsAt === now + 90_000`. 마지막 세트의 마지막 운동이면 쉬지 않는다
  - 취소하면 그 세트의 쉬는 시간만 멈춘다. 다른 세트의 것은 그대로다
  - 예정 세트(지금 세트 뒤)를 완료하려 하면 바뀌지 않는다
  - 40kg 12회 셋, 규칙 `{set:2, below:10, weight:35, reps:10}`: 2세트를 7회로 마치면 3세트가 35kg 10회, 문구는 `7회라서 남은 세트를 35kg 10회로 바꿨어요`. 되돌리면 40kg 12회. 2세트를 취소해도 되돌아간다
  - 규칙이 더 어려운 쪽이면(드는 무게가 늘거나 도와주는 무게가 줄면) 쓰지 않는다
  - 1번을 마치고 2번에서 한 세트 뒤 4번으로 옮겨 마치면 `current`는 2번이다. 옮겨도 쉬는 시간은 이어진다
  - `−10초`는 남은 시간이 0 아래로 가지 않는다
  - 무게가 null인 운동에서 첫 세트의 무게를 정하면 남은 세트에도 들어간다. 이미 무게가 있으면 그 세트만 바뀐다
  - 공백뿐인 메모는 저장하지 않는다. 메모에는 마친 세트 수와 그 세트의 무게, 횟수가 붙는다
  - `finish`: 완료한 세트만 담고 루틴 이름과 운동 이름을 함께 담는다. `date`는 시작한 날이다
  - `summary`: 그림 24의 열세 세트로 `volume === 5391`, `sets === 13`. 도와주는 무게는 합에서 빠진다. 무게×횟수가 가장 큰 줄의 너비 합이 1이고, 맨몸과 도와주는 무게는 횟수에 비례하며 글자는 `10회`
- [ ] **Step 2:** 실패 확인 → 구현 → 통과
- [ ] **Step 3:** 커밋 `feat: add workout progress rules`

### Task 4: 저장 순서와 다시 시도

**Files:** Create `app/web/src/native.ts`, `src/store.ts`; Test `app/web/test/store.test.ts`

**Interfaces:** Produces

```ts
interface Native {                                        // 테스트와 브라우저에서는 가짜를 쓴다
  readAll(): Promise<Record<string, unknown>>
  write(name: string, value: unknown): Promise<void>      // 파일에 쓴 뒤에만 끝난다
  remove(name: string): Promise<void>
  setRestAlarm(endsAt: number | null, body: string): Promise<void>
  share(pngBase64: string): Promise<void>
  savePhoto(pngBase64: string): Promise<'saved' | 'denied'>
  openSettings(): Promise<void>
}
class Store {
  static open(native: Native, now: () => Date): Promise<Store>
  state: AppState; records: RecordFile[]; active: Active | null
  unsaved: Set<string>                                    // 아직 폰에 없는 세트 id
  subscribe(fn: () => void): () => void
  updateActive(next: Active): void                        // 화면은 바로 바뀌고 저장은 뒤따른다
  saveMemo(text: string): Promise<boolean>
  finishWorkout(): Promise<RecordFile | null>
  markRunDone(): Promise<void>
  changeToday(plan: DayPlan): Promise<void>
  retry(): void
}
```

파일 이름은 `state`, `active`, `records/<id>`다. 끝낼 때는 기록 쓰기 → `state` 쓰기(차례, 쓴 계획) → `active` 지우기 순서다. 열 때 `active`의 id가 기록에 있으면 남은 두 일을 마저 한다. `complete`가 같은 기록을 두 번 세지 않으므로 다시 해도 안전하다. 실패한 저장은 1, 2, 4초 뒤, 그다음은 5초마다 다시 한다. 저장은 한 번에 하나씩, 항상 최신 내용으로 한다.

- [ ] **Step 1: 실패하는 테스트를 쓴다** (가짜 `Native`는 메모리에 쓰고, 정한 순서에서 실패할 수 있다)
  - 세트를 마친 뒤 새 `Store`를 열면 체크와 `rest.endsAt`이 그대로다
  - 쓰기가 실패하면 그 세트가 `unsaved`에 있고, 다음 시도가 성공하면 빠진다. 그 사이 마친 다른 세트도 함께 저장된다
  - 끝내기의 세 단계 각각에서 멈춘 뒤 다시 열면 기록은 하나, 차례는 한 칸, `active`는 없다
  - 24일 23:50에 시작해 25일 00:20에 끝내면 기록은 24일, 25일은 다음 차례다
  - `saveMemo`가 실패하면 false이고 메모는 `active`에 들어가지 않는다. 다시 부르면 하나만 들어간다
  - 세트도 메모도 없이 끝내면 기록이 없고 차례가 그대로다
- [ ] **Step 2:** 실패 확인 → 구현 → 통과
- [ ] **Step 3:** 커밋 `feat: save workouts before confirming`

### Task 5: 앱 뼈대와 오늘 화면

**Files:** Create `app/project.yml`, `app/Phone/{PhoneApp,WebScreen,Bridge}.swift`, `app/web/build.mjs`, `index.html`, `src/{main.tsx,style.css}`, `src/ui/TabBar.tsx`, `src/screens/{Today,Placeholder}.tsx`; `spike/Fonts`를 `app/Fonts`로 복사; `.gitignore`에 `node_modules/`, `app/web/dist/`

- [ ] **Step 1:** `build.mjs`로 IIFE 한 파일(`dist/app.js`)을 만든다. WKWebView는 `file://`에서 모듈 스크립트를 막기 때문이다. XcodeGen의 빌드 전 단계에서 `npm run build`를 돌린다
- [ ] **Step 2:** `Bridge`는 `WKScriptMessageHandlerWithReply`로 받아 `DocumentStore`(Application Support)에 쓰고 답한다. 오류는 문구로 답해 웹의 Promise가 실패하게 한다
- [ ] **Step 3:** 오늘 화면의 상태를 만든다: 근력운동(`02`), 펼침(`08`), 휴식(`35`), 루틴 없음(`09`, `클로드에게 부탁할 말 복사`는 숨김), 러닝(`러닝 했어요`만), 마친 뒤 `오늘 요약 보기`. 펼친 목록은 다음 차례부터, 같은 것은 한 번만, `휴식`은 끝. 색과 크기는 `mockups/Today*.dc.html`에서 확인한다
- [ ] **Step 4:** 브라우저 창 390×844에서 가짜 `Native`와 그림 속 숫자로 띄워 캡처하고, 그림과 나란히 비교해 다른 점을 고친다
- [ ] **Step 5:** `cd app && xcodegen generate && xcodebuild -scheme Workout -destination 'platform=iOS Simulator,name=iPhone 18 Pro' build` → `BUILD SUCCEEDED`. 시뮬레이터에서 휴식으로 바꾼 뒤 앱을 다시 켜도 휴식이다
- [ ] **Step 6:** 커밋 `feat: add phone app with today screen`

### Task 6: 운동 중과 쉬는 시간

**Files:** Create `src/screens/Workout.tsx`, `src/ui/{SetRow,Notice,WorkPanel,RestPanel}.tsx`, `app/Phone/RestAlarm.swift`

- [ ] **Step 1:** 그림 `01`(폰), `03`, `16`, `17`과 `DESIGN.md`의 `모두 마침`을 만든다. `자세와 팁`은 숨긴다. 알림 줄은 하나만: 저장 실패, 자동 조정 순서
- [ ] **Step 2:** 세트 줄만 스크롤하고, 지금 또는 다음 세트가 늘 보이게 한다
- [ ] **Step 3:** `RestAlarm`은 `UNUserNotificationCenter`에 하나만 예약하고 시각이 바뀌면 바꾼다. 권한은 첫 `운동 시작`에서 묻는다. 앱이 앞에 있을 때도 소리가 난다. 알림 글은 `다음 40kg 12회`
- [ ] **Step 4:** 앱이 켜질 때 `active`가 있으면 오늘 화면 대신 바로 이 화면을 연다
- [ ] **Step 5:** 브라우저에서 그림 넷과 비교한다. 시뮬레이터에서 쉬는 중에 앱을 강제로 끄고 다시 열어 남은 시간이 이어지는지, 화면을 잠근 채 알림이 오는지 본다
- [ ] **Step 6:** 커밋 `feat: add workout and rest screens`

### Task 7: 운동 순서, 끝내기, 메모

**Files:** Create `src/screens/{Order,EndConfirm,Memo,PastMemo}.tsx`

- [ ] **Step 1:** 그림 `11`, `12`, `13`, `14`를 만든다. 세트도 메모도 없을 때의 문구는 `DESIGN-ADDED.md` 1-3을 그대로 쓴다
- [ ] **Step 2:** 그림 `05`, `20`을 만든다. 글이 비면 `메모 저장`을 눌러도 저장하지 않는다. 키보드 위에 버튼이 보이게 `visualViewport` 높이에 맞춘다
- [ ] **Step 3:** 그림 `18`, `19`를 만든다. 지난 메모는 그 운동의 가장 최근 기록에서, 답은 계획의 `note`에서 가져온다
- [ ] **Step 4:** 그림 일곱 장과 비교하고, 시뮬레이터에서 한글 키보드로 메모를 쓴다
- [ ] **Step 5:** 커밋 `feat: add order, end and memo screens`

### Task 8: 오늘 요약과 공유 이미지

**Files:** Create `src/screens/Summary.tsx`, `src/shareImage.ts`, `app/Phone/Sharing.swift`

- [ ] **Step 1:** `drawShareImage(record: RecordFile): Promise<string>`(PNG base64, 1080×1350)를 canvas로 그린다. 값은 `DESIGN.md`의 `공유 이미지`. 글꼴이 준비된 뒤 그린다. 메모와 심박수는 넣지 않는다
- [ ] **Step 2:** 그림 `06`, `21`, `22`를 만든다. 사진은 추가만 하는 권한(`NSPhotoLibraryAddUsageDescription`: `요약 이미지를 사진에 저장해요.`)으로 저장한다
- [ ] **Step 3:** 만든 이미지를 `07-share-image.png`와 비교한다. 운동 8개와 맨몸, 도와주는 무게가 섞인 기록도 한 장에 들어가는지 본다
- [ ] **Step 4:** 커밋 `feat: add summary and share image`

### Task 9: 끝까지 확인

- [ ] **Step 1:** `npm test`(app/web, packages/schedule), `npx tsc --noEmit`, `swift test` 모두 통과. `grep -rnE '상체|하체' app/web/src app/Phone --include='*.ts' --include='*.tsx' --include='*.swift'` 결과 없음
- [ ] **Step 2:** 시뮬레이터에서 루틴 하나를 처음부터 끝까지 기록하고, 다시 켜서 `오늘 요약 보기`와 다음 날의 차례를 확인한다
- [ ] **Step 3:** 앱 아이콘 `33-app-icon.png`을 넣고 원진의 아이폰에 설치한다. 원진이 헬스장에서 한 번 쓰고 불편한 점을 적는다
- [ ] **Step 4:** `docs/design/needed-screens-2.md`의 5, 6번 그림이 와 있으면 맞춘다

## 이다음

3-2 계획: 달력(`23`, `24`, `37`), 루틴(`38`~`45`, `47`), 운동 추가와 목록(`26`, `27`, `46`, `48`), 설정(`28`, Life Hub 상자는 2단계 뒤). 마지막에 앱 안에서 다섯 루틴을 만들어 코드 변경 0줄을 확인한다.
