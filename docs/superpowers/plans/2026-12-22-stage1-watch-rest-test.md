# 1단계: 워치 휴식 시간 시험 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 폰의 웹 화면에서 세트를 체크하면 워치에 쉬는 시간이 뜨고, 손목을 내린 채로도 제때 진동하는지 실제 기기에서 확인한다.

**Architecture:** 아이폰 앱은 웹 화면 하나를 담고, 체크를 받으면 끝나는 시각을 워치로 보낸다. 워치 앱은 근력운동 기록을 켠 채 그 시각까지 남은 시간을 보여주고 진동한다. 시험용 코드는 `spike/`에만 두고, 본 앱에서 다시 쓸 시간 계산만 `packages/WorkoutCore`에 둔다.

**Tech Stack:** Swift, SwiftUI, WKWebView, WatchConnectivity, HealthKit, XcodeGen, Swift Testing

**Spec:** `docs/superpowers/specs/2026-12-22-workout-design.md`

## Global Constraints

- 폰과 워치 화면은 `docs/design/DESIGN.md`를 따른다. 시험판이라도 워치의 쉬는 화면과 다 쉰 화면은 디자인대로 만든다.
- 남은 초를 세지 않고 **끝나는 시각**을 저장하고 보낸다.
- 워치는 운동 기록을 한 번에 하나만 돌릴 수 있다. 시험 중에는 애플 피트니스와 플릭을 끈다.
- 무료 애플 계정(Personal Team)으로 서명한다. 설치한 앱은 7일 뒤 만료된다.
- 최소 버전은 iOS 18.0, watchOS 11.0이다. 기기가 더 낮으면 낮추지 말고 원진에게 묻는다.
- 번들 ID는 `com.kingjnu.workoutspike`, 워치는 `com.kingjnu.workoutspike.watch`.
- 서버, 로그인, Life Hub 연결, 기록 저장은 만들지 않는다.
- `spike/` 안의 코드는 시험이 끝나면 버린다.

## Review Focus

1. 워치가 연결되지 않은 순간에 체크함: 폰은 쉬는 시간을 계속 보여주고, 다시 연결되면 워치도 맞는 시간으로 따라온다. (작업 1, 4, 6)
2. 메시지가 쉬는 시간이 끝난 뒤 도착함: 워치가 뒤늦게 진동하지 않는다. (작업 1)
3. 같은 체크가 두 번 도착함: 시간이 다시 시작되거나 두 번 진동하지 않는다. (작업 1)
4. 쉬는 중에 건너뛰기나 +10초를 누름: 예전 끝 시각에 진동하지 않는다. (작업 1, 3)
5. 운동 도중 애플 피트니스를 켬: 워치 기록이 끝난 사실을 폰에 알린다. (작업 3, 6)

## 파일 구조

| 파일 | 맡는 일 |
|---|---|
| `packages/WorkoutCore/Sources/WorkoutCore/Rest.swift` | 휴식 메시지, 남은 시간 계산, 중복과 지각 거르기 |
| `packages/WorkoutCore/Tests/WorkoutCoreTests/RestTests.swift` | 위 규칙의 테스트 |
| `spike/project.yml` | 두 앱의 Xcode 설정(XcodeGen) |
| `spike/Phone/PhoneApp.swift`, `WebScreen.swift`, `PhoneLink.swift`, `HealthReader.swift` | 폰 앱, 웹 화면, 워치 통신, 건강 앱 읽기 |
| `spike/Phone/web/index.html` | 체크 버튼이 있는 웹 화면 |
| `spike/Watch/WatchApp.swift`, `RestScreen.swift`, `WorkoutSession.swift`, `WatchLink.swift` | 워치 앱, 화면, 운동 기록과 진동, 폰 통신 |
| `docs/results/2026-watch-rest-test.md` | 실제 기기 측정 결과와 결정 |

---

### Task 1: 휴식 시간 규칙

**Files:**
- Create: `packages/WorkoutCore/Package.swift`, `packages/WorkoutCore/Sources/WorkoutCore/Rest.swift`
- Test: `packages/WorkoutCore/Tests/WorkoutCoreTests/RestTests.swift`

**Interfaces:**
- Produces:

```swift
public struct RestMessage: Equatable, Sendable {
    public let setId: String      // 세트마다 고유
    public let revision: Int      // 같은 휴식을 고칠 때마다 1씩 증가, 처음은 0
    public let endsAt: Date       // 건너뛰기는 endsAt을 누른 시각으로 보낸다
    public let total: Int         // 처음 정한 휴식 길이(초)
    public let next: String       // "다음 40kg 12회"
    public init(setId: String, revision: Int, endsAt: Date, total: Int, next: String)
    public init?(dictionary: [String: Any])
    public var dictionary: [String: Any] { get }   // endsAt은 1970년 기준 초(Double)
}
public func remainingSeconds(until end: Date, now: Date) -> Int   // 올림, 최소 0
public struct RestInbox: Sendable {
    public init()
    public private(set) var current: RestMessage?
    public enum Outcome: Equatable, Sendable { case show, ended, ignored }
    public mutating func accept(_ message: RestMessage, now: Date) -> Outcome
}
```

- [ ] **Step 1: 실패하는 테스트를 쓴다**

```swift
import Foundation
import Testing
@testable import WorkoutCore

let t0 = Date(timeIntervalSince1970: 1_800_000_000)
func msg(_ id: String = "a", _ rev: Int = 0, _ sec: Double = 90) -> RestMessage {
    RestMessage(setId: id, revision: rev, endsAt: t0.addingTimeInterval(sec), total: 90, next: "다음 40kg 12회")
}

@Test func remainingRoundsUpAndStopsAtZero() {
    #expect(remainingSeconds(until: t0.addingTimeInterval(71.2), now: t0) == 72)
    #expect(remainingSeconds(until: t0.addingTimeInterval(-3), now: t0) == 0)
}
@Test func dictionaryRoundTrips() {
    #expect(RestMessage(dictionary: msg().dictionary) == msg())
    #expect(RestMessage(dictionary: ["setId": "a"]) == nil)
}
@Test func duplicateIsIgnored() {
    var inbox = RestInbox()
    #expect(inbox.accept(msg(), now: t0) == .show)
    #expect(inbox.accept(msg(), now: t0) == .ignored)
}
@Test func lateArrivalIsIgnored() {
    var inbox = RestInbox()
    #expect(inbox.accept(msg("a", 0, 90), now: t0.addingTimeInterval(95)) == .ignored)
    #expect(inbox.current == nil)
}
@Test func newerRevisionReplacesAndOlderIsIgnored() {
    var inbox = RestInbox()
    _ = inbox.accept(msg("a", 0, 90), now: t0)
    #expect(inbox.accept(msg("a", 1, 100), now: t0) == .show)
    #expect(inbox.accept(msg("a", 0, 90), now: t0) == .ignored)
    #expect(inbox.current?.revision == 1)
}
@Test func skipEndsCurrentRest() {
    var inbox = RestInbox()
    _ = inbox.accept(msg("a", 0, 90), now: t0)
    #expect(inbox.accept(msg("a", 1, 0), now: t0) == .ended)
    #expect(inbox.current == nil)
    #expect(inbox.accept(msg("a", 0, 90), now: t0) == .ignored)
}
@Test func newSetStartsFresh() {
    var inbox = RestInbox()
    _ = inbox.accept(msg("a", 2, 90), now: t0)
    #expect(inbox.accept(msg("b", 0, 90), now: t0) == .show)
}
```

- [ ] **Step 2: 실패를 확인한다**

Run: `swift test --package-path packages/WorkoutCore`
Expected: `RestMessage`를 찾을 수 없다는 컴파일 오류

- [ ] **Step 3: `Rest.swift`에 위 인터페이스를 구현한다**

`RestInbox`는 본 적 있는 `setId`마다 가장 큰 `revision`을 기억한다. 그보다 크지 않은 것은 무시한다. 새 메시지가 이미 끝난 시각이면, 지금 보여주는 세트의 것일 때만 `.ended`이고 아니면 `.ignored`다.

- [ ] **Step 4: 통과를 확인한다**

Run: `swift test --package-path packages/WorkoutCore`
Expected: 테스트 7개 통과

- [ ] **Step 5: 커밋한다**

```bash
git add packages && git commit -m "feat: add rest timing rules"
```

### Task 2: 두 기기에 설치되는 빈 앱

**Files:**
- Create: `spike/project.yml`, `spike/Phone/PhoneApp.swift`, `spike/Watch/WatchApp.swift`, `.gitignore`

**Interfaces:**
- Produces: XcodeGen 타깃 `Spike`(iOS)와 `SpikeWatch`(watchOS). 둘 다 `WorkoutCore`에 의존하고, `Spike`가 `SpikeWatch`를 포함한다.

- [ ] **Step 1: 준비 상태를 확인한다**

Run: `xcodebuild -version && xcrun devicectl list devices && which xcodegen`
Expected: Xcode 버전, 연결된 아이폰, xcodegen 경로가 나온다. xcodegen이 없으면 `brew install xcodegen`.

원진이 직접 할 일: App Store에서 Xcode 설치, Xcode 설정에서 애플 계정 로그인, 아이폰과 워치의 개발자 모드 켜기, 케이블로 아이폰 연결. 비밀번호는 묻지도 받지도 않는다.

- [ ] **Step 2: `project.yml`을 쓴다**

정해진 값: 두 타깃에 HealthKit 권한. 워치의 `WKBackgroundModes`는 `workout-processing`과 `audio`(화면이 꺼진 채 진동하는 데 둘 다 필요). 두 앱 모두 `NSHealthShareUsageDescription`은 `운동 시간과 심박수를 읽어 기록에 보여줘요.`, `NSHealthUpdateUsageDescription`은 `근력운동을 건강 앱에 저장해요.` 폰은 세로 화면만. 서명 팀 ID는 커밋하지 않는 `spike/Local.xcconfig`에서 읽는다.

- [ ] **Step 3: 빌드한다**

Run: `cd spike && xcodegen generate && xcodebuild -scheme Spike -destination 'generic/platform=iOS' -allowProvisioningUpdates build`
Expected: `BUILD SUCCEEDED`. HealthKit 때문에 무료 계정 서명이 거절되면 멈추고 오류 문구를 원진에게 보여준다. 이것도 시험 결과다.

- [ ] **Step 4: 두 기기에서 연다**

Xcode에서 아이폰에 실행한 뒤 워치에도 앱이 설치됐는지 확인한다. Expected: 폰과 워치에 각각 `준비됨`이 보인다.

- [ ] **Step 5: 커밋한다**

`.gitignore`에 `*.xcodeproj`, `Local.xcconfig`, `DerivedData/`를 넣는다.

```bash
git add .gitignore spike && git commit -m "chore: add phone and watch test apps"
```

### Task 3: 워치의 쉬는 화면과 진동

**Files:**
- Create: `spike/Watch/RestScreen.swift`, `spike/Watch/WorkoutSession.swift`
- Modify: `spike/Watch/WatchApp.swift`

**Interfaces:**
- Consumes: `RestMessage`, `RestInbox`, `remainingSeconds`
- Produces:

```swift
@MainActor @Observable final class WorkoutSession {
    enum Phase: Equatable { case idle, lifting, resting(RestMessage), restOver(RestMessage), interrupted }
    private(set) var phase: Phase
    var onInterrupted: (() -> Void)?
    func start() async throws
    func receive(_ message: RestMessage)
    func dismissRestOver()
    func end() async throws          // 건강 앱에 운동 한 건으로 저장
}
```

- [ ] **Step 1: `WorkoutSession`을 구현한다**

`.traditionalStrengthTraining`, `.indoor`로 `HKWorkoutSession`과 live builder를 시작한다. `receive`는 `RestInbox`를 거친다. `.show`이면 이전 진동 예약을 취소하고 `endsAt`에 다시 예약한다. 끝나면 `WKInterfaceDevice.current().play(.notification)`을 한 번 부르고 `.restOver`로 바꾼다. 다른 앱 때문에 기록이 끝나면(`errorAnotherWorkoutSessionStarted`) `.interrupted`로 바꾸고 `onInterrupted`를 부른다.

- [ ] **Step 2: `RestScreen`을 디자인대로 만든다**

`screens/04-watch-four-states.png`의 세 번째(쉬는 중)와 네 번째(다 쉼)를 만든다. 남은 시간은 직접 만든 1초 타이머가 아니라 시스템이 갱신하는 `Text(timerInterval:countsDown:)`로 그린다. 손목을 내리면 직접 만든 타이머는 늦어질 수 있다. 시험용으로 `idle` 화면에 `시작`과 `10초 쉬기` 버튼을 둔다.

- [ ] **Step 3: 워치만으로 확인한다**

`시작` → `10초 쉬기` → 손목 내리기. Expected: 10초 뒤 한 번 진동하고, 손목을 올리면 노란 `다음 세트` 화면이 보인다. 화면을 캡처해 디자인 그림과 비교하고 다른 점을 고친다.

- [ ] **Step 4: 끊김을 확인한다**

`시작`한 뒤 애플 피트니스에서 다른 운동을 시작한다. Expected: 시험 앱이 `다른 운동이 시작돼 기록이 끝났어요`를 보여준다.

- [ ] **Step 5: 커밋한다**

```bash
git add spike/Watch && git commit -m "feat: show rest on watch with haptic"
```

### Task 4: 폰의 체크를 워치로 보내기

**Files:**
- Create: `spike/Phone/web/index.html`, `spike/Phone/WebScreen.swift`, `spike/Phone/PhoneLink.swift`, `spike/Watch/WatchLink.swift`
- Modify: `spike/Phone/PhoneApp.swift`, `spike/Watch/WatchApp.swift`

**Interfaces:**
- Consumes: `RestMessage`, `WorkoutSession.start()`, `WorkoutSession.receive(_:)`, `WorkoutSession.onInterrupted`
- Produces:
  - 웹 → 앱: `window.webkit.messageHandlers.workout.postMessage({ type, ... })`. `type`은 `start`, `rest`(`setId`, `revision`, `endsAt`, `total`, `next`), `end`.
  - 앱 → 웹: `window.workoutEvent({ type })`. `type`은 `delivered`, `queued`, `watchInterrupted`.

- [ ] **Step 1: 웹 화면을 만든다**

`screens/01-workout-phone-and-watch.png`의 아래 패널만 만든다. 세트 중 파란 패널의 `세트 완료`, 쉬는 중 노란 패널의 남은 시간과 `−10초` `+10초` `건너뛰기`. 휴식 길이는 90초. 위에는 시험용으로 마지막 전송 상태를 글자로 보여준다. 버튼을 누를 때마다 같은 `setId`의 `revision`을 1 올려 보낸다.

- [ ] **Step 2: 전송을 구현한다**

`start`는 `HKHealthStore.startWatchApp(toHandle:)`로 워치 앱을 깨운다. `rest`는 `WCSession`이 연결돼 있으면 `sendMessage`로 보내고 응답이 오면 `delivered`. 연결되지 않았거나 오류가 나면 `transferUserInfo`로 넣고 `queued`. 워치는 두 경로 모두 `WorkoutSession.receive`로 넘긴다.

- [ ] **Step 3: 워치가 꺼진 경우를 확인한다**

워치를 비행기 모드로 두고 `세트 완료`를 누른다. Expected: 폰의 쉬는 시간은 그대로 흐르고 `queued`가 보인다. 30초 뒤 비행기 모드를 끄면 워치에 폰과 같은 남은 시간이 뜬다. 90초가 지난 뒤 끄면 워치는 진동하지 않는다.

- [ ] **Step 4: 건너뛰기를 확인한다**

쉬는 중에 `건너뛰기`를 누르고 90초를 기다린다. Expected: 워치가 바로 세트 화면으로 돌아가고, 원래 끝 시각에 진동하지 않는다.

- [ ] **Step 5: 커밋한다**

```bash
git add spike && git commit -m "feat: send rest from phone web view to watch"
```

### Task 5: 건강 앱 읽기

**Files:**
- Create: `spike/Phone/HealthReader.swift`
- Modify: `spike/Phone/PhoneApp.swift`

**Interfaces:**
- Produces: `struct CardioRow { let id: UUID; let kind: String; let minutes: Int; let kilometers: Double?; let averageHeartRate: Int? }`, `func recentCardio(limit: Int) async throws -> [CardioRow]`

- [ ] **Step 1: `recentCardio`를 구현한다**

달리기, 걷기, 자전거, 로잉, 계단 오르기만 최신순으로 읽는다. 이 앱이 저장한 근력운동은 넣지 않는다.

- [ ] **Step 2: 시험용 목록 화면에 최근 5건을 보여준다**

읽을 권한이 없는 것과 기록이 없는 것은 구분할 수 없다. 목록이 비면 `가져온 유산소가 없어요. 건강 앱 권한을 확인해 주세요.`라고 쓴다.

- [ ] **Step 3: 실제 기록과 비교한다**

Expected: 애플 피트니스에 있는 최근 유산소와 시간, 거리, 평균 심박수가 같다. 작업 3에서 저장한 근력운동은 피트니스 앱에 한 건으로 보이고, 이 목록에는 없다.

- [ ] **Step 4: 커밋한다**

실제 수치가 담긴 캡처는 커밋하지 않는다.

```bash
git add spike/Phone && git commit -m "feat: read recent cardio from health"
```

### Task 6: 실제 운동으로 재고 결정하기

**Files:**
- Create: `docs/results/2026-watch-rest-test.md`

- [ ] **Step 1: 결과 표를 만든다**

열은 `번호 | 폰 화면 켜짐/꺼짐 | 손목 | 진동 옴 | 폰과 워치의 시간 차이(초) | 메모`. 행은 10개. 다섯 번은 폰을 켜 두고, 다섯 번은 폰을 끄고 주머니에 넣는다. 모두 쉬는 동안 손목을 내렸다가 올린다.

- [ ] **Step 2: 원진이 헬스장에서 10세트를 잰다**

애플 피트니스와 플릭은 끈다. 화면 위의 버튼이 손목에서 누르기 편한지도 적는다.

- [ ] **Step 3: 통과 기준과 비교한다**

| 기준 | 통과 |
|---|---|
| 진동 | 10번 중 10번 |
| 손목을 올렸을 때 남은 시간 | 폰과 1초 이내 |
| 무료 계정으로 건강 앱 읽기 | 됨 |
| 근력운동 한 건이 애플 피트니스에 보임 | 됨 |

- [ ] **Step 4: 결정을 적는다**

모두 통과하면 `결정: 폰 앱과 워치 앱으로 진행`. 하나라도 실패하면 원인과 함께 적고 멈춘다. 웹앱으로 바꿀지는 원진이 정한다. 기준을 낮춰 통과로 만들지 않는다.

- [ ] **Step 5: 커밋한다**

```bash
git add docs/results && git commit -m "docs: record watch rest test results"
```

## 이다음

이 결과에 따라 도구와 통신 방식이 정해지므로 3단계(폰 앱)와 4단계(워치와 유산소)의 계획은 시험 뒤에 쓴다. 2단계(Life Hub)는 이 시험과 상관없이 필요해 따로 계획할 수 있다.
