import Foundation
import HealthKit
import Observation
import WatchConnectivity
import WatchKit
import WorkoutCore

/// 화면이 보는 것. 폰에서 받고, 워치에서 한 것을 파일에 쓴 뒤 폰에 보낸다.
@MainActor @Observable
final class WatchModel: NSObject {
    enum Screen: Equatable { case idle, lifting, editing, resting, restOver, ready, going, nextSection, cardioOver, finished, interrupted, missed }
    enum Field { case weight, reps }
    struct Draft: Equatable {
        let setId: String
        var field: Field
        var weight: Double?
        var reps: Int
    }

    private(set) var workout: WatchWorkout?
    private(set) var idle: WatchSnapshot.Idle?
    private(set) var resting: WatchWorkout.Rest?
    private(set) var draft: Draft?
    /// 시간이 다 된 유산소. `확인`을 누를 때까지 보여준다.
    private(set) var cardioOver: (name: String, minutes: Int)?
    /// 막 시작한 구간. 5초 동안 화면 전체에 보여준다.
    private(set) var nextSection: WatchWorkout.SetEntry?
    private var restOver = false
    private var interrupted = false
    /// 저절로 이어 재지 못한 것의 종류.
    private(set) var missed: Measure?
    /// 유산소를 시작하고 3초를 세는 동안.
    private var counting = false

    @ObservationIgnored private var box: WatchBox
    @ObservationIgnored private let recorder = Recorder()
    /// 지금 재야 하는 것과, 그렇게 바뀐 시각.
    @ObservationIgnored private var wanted: WatchWorkout.Piece?
    @ObservationIgnored private var turnedAt = Date()
    /// 재고 있는 것. 폰이 깨워서 시작했으면 다음 모습이 올 때까지 모른다. 앱이 꺼졌다 켜져도 이어 잰다.
    @ObservationIgnored private var recorded: WatchWorkout.Piece? {
        didSet {
            facts = nil
            UserDefaults.standard.set(recorded.flatMap { try? JSONEncoder().encode($0) }, forKey: Self.recordedKey)
        }
    }
    private static let recordedKey = "recorded"
    /// 재던 것에 한 것이 있으면 건강 앱에 함께 적을 것.
    @ObservationIgnored private var facts: WatchWorkout.Facts?
    /// 배경에 있어 바꾸지 못하고 기다리는 종류.
    @ObservationIgnored private var waiting: Measure?
    @ObservationIgnored private var recording: Task<Void, Never>?
    @ObservationIgnored private var seenRest: WatchWorkout.Rest?
    @ObservationIgnored private var haptic: Task<Void, Never>?
    @ObservationIgnored private var seenTimer: WatchWorkout.Timer?
    @ObservationIgnored private var cardioHaptic: Task<Void, Never>?
    @ObservationIgnored private var closing: Task<Void, Never>?
    @ObservationIgnored private var buzzing: Task<Void, Never>?
    @ObservationIgnored private var sending: Task<Void, Never>?
    @ObservationIgnored private var shown = (screen: Screen.idle, paused: false, at: Date.distantPast)

    override init() {
        let directory = URL.applicationSupportDirectory.appending(path: "workout")
        // 폴더를 만들 수 없으면 체크를 지킬 수 없다. 임시 폴더로라도 열어 화면은 보이게 한다.
        box = (try? WatchBox(directory: directory)) ?? (try! WatchBox(directory: .temporaryDirectory.appending(path: "workout")))
        super.init()
        recorder.onInterrupted = { [weak self] in self?.recordingStopped() ?? nil }
        refresh()
        recover()
        WCSession.default.delegate = self
        WCSession.default.activate()
    }

    var screen: Screen {
        if workout != nil, interrupted { return .interrupted }
        // 시간이 다 돼 운동이 저절로 끝나도 `확인`을 누를 때까지 남는다.
        if cardioOver != nil { return .cardioOver }
        guard let workout else { return .idle }
        if missed != nil { return .missed }
        if workout.isFinished { return .finished }
        // 쉬는 동안에도 고칠 수 있다. 고치는 중에 다 쉬면 진동만 한다.
        if draft != nil, resting != nil || restOver { return .editing }
        if resting != nil { return .resting }
        if restOver { return .restOver }
        if workout.timer != nil, let now = workout.now, now.exercise.load == .cardio || now.exercise.id == workout.going?.exercise.id {
            return counting ? .ready : nextSection != nil ? .nextSection : .going
        }
        return draft == nil ? .lifting : .editing
    }

    // MARK: 버튼

    func complete() { act { try $0.complete(now: Date()) } }
    func extendRest() { act { try $0.extendRest(by: 10, now: Date()) } }
    func skipRest() { act { try $0.skipRest(now: Date()) } }
    func end() { act { try $0.end(now: Date()) } }
    func startTimer() { act { try $0.startTimer(now: Date()) } }
    func extendTimer() {
        let hold = workout?.going?.exercise.load == .time
        act { try $0.extendTimer(by: hold ? 10 : 60, now: Date()) }
    }
    func beginTimer() { act { try $0.beginTimer(now: Date()) } }
    func cancelTimer() { act { try $0.cancelTimer(now: Date()) } }
    func pauseTimer() { act("멈춤") { try $0.pauseTimer(now: Date()) } }
    func resumeTimer() { act("계속") { try $0.resumeTimer(now: Date()) } }
    func finishTimer() {
        // 직접 마친 것은 알리지 않고 다음으로 간다.
        guard allowsPress else { return }
        seenTimer = nil
        act("마치기") { try $0.finishTimer(now: Date()) }
    }
    func dismissNextSection() {
        guard allowsPress else { return }
        nextSection = nil
        changed()
    }
    func dismissCardioOver() {
        guard allowsPress else { return }
        cardioOver = nil
        changed()
    }
    func dismissRestOver() {
        guard allowsPress else { return }
        restOver = false
        changed()
    }

    /// 누른 칸을 고친다. 같은 칸을 다시 누르면 정한 것으로 돌아간다.
    func edit(_ field: Field) {
        guard allowsPress, let now = workout?.now else { return }
        if draft?.field == field { return confirm() }
        var next = draft ?? Draft(setId: now.set.id, field: field, weight: now.set.weight, reps: now.set.reps)
        next.field = field
        // 비어 있으면 20kg에서 시작한다.
        if field == .weight, next.weight == nil { next.weight = 20 }
        draft = next
        changed()
    }

    func step(_ by: Int) {
        guard let now = workout?.now, var next = draft else { return }
        switch next.field {
        case .weight: next.weight = max(0, (next.weight ?? 20) + Double(by) * now.exercise.step)
        case .reps: next.reps = now.exercise.load.clamped(next.reps + by * now.exercise.load.repStep)
        }
        draft = next
    }

    func confirm() {
        guard allowsPress, let draft else { return }
        act { try $0.setNumbers(weight: draft.weight, reps: draft.reps, now: Date()) }
        self.draft = nil
        restOver = false
        changed()
    }

    /// 다른 운동 때문에 끝났거나 이어 재지 못한 기록을 다시 시작한다.
    func restart() {
        guard allowsPress else { return }
        interrupted = false
        missed = nil
        changed()
        updateRecording()
    }

    /// 화면이 바뀐 직후의 두 번째 누름은 받지 않는다. `세트 완료` 자리에 `건너뛰기`가 온다.
    private var allowsPress: Bool { Date().timeIntervalSince(shown.at) > 0.4 }

    /// 파일에 쓰지 못하면 화면도 바뀌지 않는다.
    private func act(_ pressed: String? = nil, _ change: (inout WatchBox) throws -> Void) {
        guard allowsPress else { return }
        do { try change(&box) } catch { return }
        if let pressed { journal("누름 " + pressed) }
        refresh()
        updateRecording()
        send()
    }

    // MARK: 받은 것과 화면

    private func receive(_ text: String) {
        guard let snapshot = try? JSONDecoder().decode(WatchSnapshot.self, from: Data(text.utf8)), box.receive(snapshot) else { return }
        refresh()
        updateRecording()
    }

    private func refresh() {
        let before = workout
        workout = box.workout
        if before?.head.id != workout?.head.id {
            interrupted = false
            missed = nil
            if workout != nil { cardioOver = nil }
        }
        plan(before)
        markSections(before)
        idle = box.idle
        if draft != nil, draft?.setId != workout?.now?.set.id { draft = nil }
        followRest()
        followTimer(before)
        changed()
    }

    private func changed() {
        // `계속`은 `멈춤`과 같은 자리에 온다.
        let paused = workout?.timer?.pausedAt != nil
        if shown.screen != screen || shown.paused != paused { shown = (screen, paused, Date()) }
    }

    private func followRest() {
        let rest = workout?.rest
        guard rest != seenRest else { return }
        seenRest = rest
        haptic?.cancel()
        restOver = false
        resting = rest.flatMap { $0.end > Date() ? $0 : nil }
        guard let resting else { return }
        haptic = Task { [weak self] in
            while resting.end > Date() {
                try? await Task.sleep(for: .seconds(resting.end.timeIntervalSinceNow), tolerance: .zero)
                if Task.isCancelled { return }
            }
            await self?.restEnded(resting)
        }
    }

    /// 유산소의 시간이 다 되면 마친 것으로 적고 알린다. 폰이 먼저 적었어도 워치가 알린다.
    private func followTimer(_ last: WatchWorkout?) {
        let timer = workout?.timer
        guard timer != seenTimer else { return }
        let before = seenTimer
        seenTimer = timer
        cardioHaptic?.cancel()
        counting = timer.map { $0.start > Date() } ?? false
        if nextSection?.id != timer?.setId || timer?.pausedAt != nil { nextSection = nil }
        if let timer, let before, timer.setId != before.setId, isDone(before.setId) { sectionBegan(timer) }
        if timer == nil, let before, before.pausedAt == nil, Date() > before.end.addingTimeInterval(-1) {
            if isDone(before.setId) { return cardioEnded(before, in: workout) }
            // 폰이 먼저 저장하고 끝냈다.
            if workout == nil, last?.head.kind != nil { return cardioEnded(before, in: last) }
        }
        guard let timer, timer.pausedAt == nil else { return }
        cardioHaptic = Task { [weak self] in
            // 기구에 오르느라 화면을 못 볼 수 있어 시작할 때도 진동한다.
            while timer.start > Date() {
                try? await Task.sleep(for: .seconds(timer.start.timeIntervalSinceNow), tolerance: .zero)
                if Task.isCancelled { return }
            }
            self?.countEnded(timer)
            while timer.end > Date() {
                try? await Task.sleep(for: .seconds(timer.end.timeIntervalSinceNow), tolerance: .zero)
                if Task.isCancelled { return }
            }
            self?.timeUp(timer)
        }
    }

    /// 폰이 먼저 넘겼어도 워치가 알린다.
    private func sectionBegan(_ timer: WatchWorkout.Timer) {
        // 앱이 멈춰 있다가 늦게 깨어난 것이면 알리지 않는다.
        guard let set = workout?.going?.set, Date().timeIntervalSince(timer.start) < 5 else { return }
        nextSection = set
        closing?.cancel()
        closing = Task { [weak self] in
            try? await Task.sleep(for: .seconds(5))
            guard !Task.isCancelled, let self, self.nextSection?.id == set.id else { return }
            self.nextSection = nil
            self.changed()
        }
        guard Date().timeIntervalSince(timer.start) < 2 else { return }
        buzz { [weak self] in self?.nextSection?.id == set.id }
    }

    /// 세 번 진동한다. 확인했으면 멈춘다.
    private func buzz(while wanted: @escaping @MainActor () -> Bool) {
        buzzing?.cancel()
        buzzing = Task {
            for count in 1...3 {
                if count > 1 { try? await Task.sleep(for: .seconds(1), tolerance: .zero) }
                guard !Task.isCancelled, wanted() else { return }
                WKInterfaceDevice.current().play(.notification)
            }
        }
    }

    private func isDone(_ setId: String) -> Bool {
        workout?.exercises.contains { $0.sets.contains { $0.id == setId && $0.done } } ?? false
    }

    private func countEnded(_ timer: WatchWorkout.Timer) {
        guard counting, workout?.timer == timer else { return }
        counting = false
        changed()
        if Date().timeIntervalSince(timer.start) < 2 { WKInterfaceDevice.current().play(.start) }
        plan(workout)
        updateRecording()
    }

    private func timeUp(_ timer: WatchWorkout.Timer) {
        guard workout?.timer == timer else { return }
        // 파일에 쓰지 못하면 하는 중으로 남고, 다음에 앱을 볼 때 다시 적는다.
        do { try box.settleTimer(now: Date()) } catch { return }
        refresh()
        updateRecording()
        send()
    }

    private func cardioEnded(_ timer: WatchWorkout.Timer, in workout: WatchWorkout?) {
        guard let exercise = workout?.exercises.first(where: { $0.sets.contains { $0.id == timer.setId } }),
              let set = exercise.sets.first(where: { $0.id == timer.setId }) else { return }
        // 앱이 멈춰 있다가 늦게 깨어난 것이면 알리지 않는다.
        guard Date().timeIntervalSince(timer.end) < 60 else { return }
        // 버티는 운동은 바로 쉬는 시간으로 넘어간다.
        let hold = exercise.load == .time
        if !hold { cardioOver = (exercise.name, exercise.sets.count > 1 ? totalMinutes(exercise, set) : set.reps / 60) }
        guard Date().timeIntervalSince(timer.end) < 2 else { return }
        buzz { [weak self] in hold || self?.cardioOver != nil }
    }

    /// 폰이 먼저 끝냈으면 마지막 구간이 아직 안 한 것으로 남아 있다.
    private func totalMinutes(_ exercise: WatchWorkout.Exercise, _ last: WatchWorkout.SetEntry) -> Int {
        exercise.minutes + (last.done ? 0 : last.reps / 60)
    }

    private func restEnded(_ rest: WatchWorkout.Rest) async {
        guard resting == rest else { return }
        resting = nil
        restOver = true
        changed()
        // 앱이 멈춰 있다가 늦게 깨어난 것이면 진동하지 않는다.
        guard Date().timeIntervalSince(rest.end) < 2 else { return }
        for count in 1...3 {
            if count > 1 { try? await Task.sleep(for: .seconds(1), tolerance: .zero) }
            guard !Task.isCancelled, restOver else { return }
            WKInterfaceDevice.current().play(.notification)
        }
    }

    // MARK: 운동 기록

    /// 폰의 `startWatchApp`이 깨웠다. 배경에 있어도 이때는 새로 시작할 수 있다.
    func startedByPhone(_ activity: HKWorkoutActivityType) {
        interrupted = false
        missed = nil
        changed()
        run { [self] in
            if recorder.isRecording { return await follow(woken: true) }
            // 폰이 보낸 모습이 아직 오지 않았을 수 있어 폰이 말한 종류로 시작한다.
            let measure = Measure(activity)
            try? await recorder.start(measure)
            recorded = recorder.isRecording && wanted?.measure == measure ? wanted : nil
            journal("폰이 " + (recorder.isRecording ? "시작 " : "시작하지 못함 ") + measure.rawValue)
            settle()
        }
    }

    /// 앱이 켜질 때마다 먼저 부른다. 시스템이 다시 연 것이 아니어도 재던 것이 남아 있을 수 있다.
    func recover() {
        run { [self] in
            guard !recorder.isRecording else { return }
            await recorder.recover()
            let last = UserDefaults.standard.data(forKey: Self.recordedKey).flatMap { try? JSONDecoder().decode(WatchWorkout.Piece.self, from: $0) }
            if recorder.isRecording, last?.measure == recorder.measure {
                recorded = last
                // 켜질 때는 재던 것을 몰랐다. 이어서 정한다.
                wanted = nil
                plan(workout)
            }
            await follow()
        }
    }

    /// 운동 중에 워치 앱을 직접 열어도 이어서 잰다.
    func becameActive() {
        if let timer = workout?.timer, timer.isOver(Date()) { timeUp(timer) }
        plan(nil)
        updateRecording()
        if workout == nil { Task { await recorder.askPermission() } }
        send()
    }

    /// 지금 재야 하는 것과, 재던 것에 남길 것을 정한다.
    private func plan(_ before: WatchWorkout?) {
        let now = Date()
        let next = workout?.piece(after: wanted ?? recorded, before: before, now: now)
        if next.map({ !$0.isSame(as: wanted) }) ?? (wanted != nil) {
            turnedAt = workout?.turned(from: before, now: now) ?? before?.overDate(now: now) ?? now
            wanted = next
        }
        // 폰이 끝내 운동이 사라지거나 바뀌었으면 마지막에 본 모습으로 안다.
        guard let recorded else { return }
        for seen in [before, workout].compactMap({ $0 }) where seen.head.id == recorded.workoutId {
            facts = seen.hasWork(recorded, now: now) ? seen.facts(recorded, now: now) : nil
        }
    }

    /// 끝난 구간을 건강 기록에도 구간으로 남긴다.
    private func markSections(_ before: WatchWorkout?) {
        guard let before, workout == nil || workout?.head.id == before.head.id else { return }
        let ended = before.ended(in: workout, now: Date())
        guard !ended.isEmpty else { return }
        run { [self] in await recorder.mark(ended) }
    }

    private func updateRecording() { run { [self] in await follow() } }

    /// 재는 것을 지금 재야 하는 것에 맞춘다. `woken`이면 폰이 막 깨운 것이다.
    private func follow(woken: Bool = false) async {
        let background = !woken && WKApplication.shared().applicationState == .background
        guard recorder.isRecording else {
            waiting = nil
            if wanted != nil, !interrupted, missed == nil, !background { await begin() }
            return
        }
        if recorded == nil, let wanted, recorder.measure == wanted.measure {
            recorded = wanted
            plan(workout)
        }
        guard let wanted else {
            // 폰이 깨운 것보다 폰의 모습이 늦게 오는 중이다.
            if recorded == nil, woken { return }
            // 재는 것을 멈추면 앱도 멈출 수 있어, 끝났다는 진동을 다 한 뒤에 끝낸다.
            let (end, saving) = (turnedAt, recorded == nil ? nil : facts)
            await buzzing?.value
            await recorder.end(at: end, saving: saving)
            journal("끝" + (saving == nil ? ", 남기지 않음" : ""))
            (recorded, waiting) = (nil, nil)
            return report()
        }
        guard !wanted.isSame(as: recorded) else {
            if waiting != nil {
                waiting = nil
                report()
            }
            return
        }
        if background {
            // 배경에서는 새로 시작할 수 없다. 앞의 것을 그대로 재면서 폰에 앱을 불러 달라고 한다.
            guard waiting != wanted.measure else { return }
            waiting = wanted.measure
            journal("배경이라 기다림 \(wanted.measure)")
            return report()
        }
        let (old, saving) = (recorded, recorded == nil ? nil : facts)
        recorded = nil
        do {
            try await recorder.change(to: wanted.measure, at: old == nil ? .now : turnedAt, saving: saving)
            recorded = wanted
            journal("바꿈 \(wanted.measure)" + (saving == nil ? ", 앞의 것은 남기지 않음" : ""))
        } catch {
            missed = wanted.measure
            journal("바꾸지 못함 \(wanted.measure) \((error as NSError).code)")
        }
        waiting = nil
        settle()
    }

    private func begin() async {
        guard let wanted else { return }
        do {
            try await recorder.start(wanted.measure)
            recorded = wanted
            journal("시작 \(wanted.measure)")
        } catch { journal("시작하지 못함 \(wanted.measure) \((error as NSError).code)") }
        settle()
    }

    /// 시작하는 동안 바뀐 것이 있으면 다음 차례에 따라간다.
    private func settle() {
        plan(workout)
        changed()
        report()
    }

    /// 시작과 끝내기가 겹치지 않게 차례로 한다.
    private func run(_ work: @escaping @MainActor () async -> Void) {
        let before = recording
        recording = Task {
            await before?.value
            await work()
            // 바꾸지 못해 앞의 것을 재고 있을 때는 멈추지 않는다.
            await recorder.setPaused(workout?.timer?.pausedAt != nil && recorded.map { $0.isSame(as: wanted) } == true)
        }
    }

    /// 다른 운동이 시작돼 끝났다. 그때까지 잰 것에 적을 것을 돌려준다.
    private func recordingStopped() -> WatchWorkout.Facts? {
        plan(workout)
        let kept = facts
        recorded = nil
        journal("다른 운동 때문에 끝남")
        guard workout != nil else { return kept }
        interrupted = true
        changed()
        report()
        return kept
    }

    /// 건강 앱의 기록이 언제 바뀌었는지 나중에 확인하는 글. 운동 내용과 심박수는 적지 않는다.
    private func journal(_ text: String) {
        let file = URL.applicationSupportDirectory.appending(path: "recording.log")
        let state = switch WKApplication.shared().applicationState { case .active: "켜짐"; case .inactive: "손목 내림"; default: "배경" }
        let lines = ((try? String(contentsOf: file, encoding: .utf8)) ?? "").split(separator: "\n").suffix(199)
        let line = "\(Date().formatted(.iso8601)) \(state) \(text)"
        try? Data((lines + [Substring(line)]).joined(separator: "\n").utf8).write(to: file, options: .atomic)
    }

    // MARK: 폰에 보내기

    private var status: [String: Any] {
        ["recording": recorder.isRecording, "interrupted": interrupted, "waiting": waiting?.rawValue ?? ""]
    }

    private func report() {
        guard WCSession.default.activationState == .activated, WCSession.default.isReachable else { return }
        WCSession.default.sendMessage(status, replyHandler: nil) { @Sendable _ in }
    }

    /// 폰이 파일에 썼다고 답할 때까지 다시 보낸다. 같은 체크는 폰이 한 번만 넣는다.
    private func send() {
        sending?.cancel()
        guard !box.outgoing.isEmpty else { return }
        sending = Task { [weak self] in
            while !Task.isCancelled, let self, !self.box.outgoing.isEmpty {
                self.sendOnce()
                try? await Task.sleep(for: .seconds(5))
            }
        }
    }

    private func sendOnce() {
        guard WCSession.default.activationState == .activated, let data = try? JSONEncoder().encode(box.outgoing) else { return }
        let events = ["events": String(decoding: data, as: UTF8.self)]
        if WCSession.default.isReachable {
            WCSession.default.sendMessage(status.merging(events) { $1 }, replyHandler: nil) { @Sendable _ in }
        } else {
            // 앱을 닫아도 연결되면 시스템이 보낸다. 늘 전체를 보내므로 마지막 것만 둔다.
            let queued = WCSession.default.outstandingUserInfoTransfers
            if queued.contains(where: { $0.userInfo["events"] as? String == events["events"] }) { return }
            queued.forEach { $0.cancel() }
            WCSession.default.transferUserInfo(events)
        }
    }
}

extension WatchModel: WCSessionDelegate {
    nonisolated func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) {
        let text = session.receivedApplicationContext["snapshot"] as? String
        Task { @MainActor in
            if let text { self.receive(text) }
            self.report()
            self.send()
        }
    }

    nonisolated func sessionReachabilityDidChange(_ session: WCSession) {
        Task { @MainActor in
            self.report()
            self.send()
        }
    }

    nonisolated func session(_ session: WCSession, didReceiveApplicationContext context: [String: Any]) {
        guard let text = context["snapshot"] as? String else { return }
        Task { @MainActor in self.receive(text) }
    }

    nonisolated func session(
        _ session: WCSession, didReceiveMessage message: [String: Any], replyHandler: @escaping ([String: Any]) -> Void
    ) {
        let text = message["snapshot"] as? String
        nonisolated(unsafe) let reply = replyHandler
        Task { @MainActor in
            if let text { self.receive(text) }
            reply(self.status)
        }
    }
}
