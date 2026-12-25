import Foundation
import Observation
import WatchConnectivity
import WatchKit
import WorkoutCore

/// 화면이 보는 것. 폰에서 받고, 워치에서 한 것을 파일에 쓴 뒤 폰에 보낸다.
@MainActor @Observable
final class WatchModel: NSObject {
    enum Screen: Equatable { case idle, lifting, editing, resting, restOver, ready, going, cardioOver, finished, interrupted }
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
    private var restOver = false
    private var interrupted = false
    /// 유산소를 시작하고 3초를 세는 동안.
    private var counting = false

    @ObservationIgnored private var box: WatchBox
    @ObservationIgnored private let recorder = Recorder()
    /// 재고 있는 운동. 폰이 깨워서 시작했으면 다음 모습이 올 때까지 모른다.
    @ObservationIgnored private var recordedId: String?
    @ObservationIgnored private var recording: Task<Void, Never>?
    @ObservationIgnored private var seenRest: WatchWorkout.Rest?
    @ObservationIgnored private var haptic: Task<Void, Never>?
    @ObservationIgnored private var seenTimer: WatchWorkout.Timer?
    @ObservationIgnored private var cardioHaptic: Task<Void, Never>?
    @ObservationIgnored private var buzzing: Task<Void, Never>?
    /// 하던 운동에서 마친 세트의 수. 끝난 뒤 건강 앱에 남길지 정한다.
    @ObservationIgnored private var doneCount = 0
    @ObservationIgnored private var sending: Task<Void, Never>?
    @ObservationIgnored private var shown = (screen: Screen.idle, at: Date.distantPast)

    override init() {
        let directory = URL.applicationSupportDirectory.appending(path: "workout")
        // 폴더를 만들 수 없으면 체크를 지킬 수 없다. 임시 폴더로라도 열어 화면은 보이게 한다.
        box = (try? WatchBox(directory: directory)) ?? (try! WatchBox(directory: .temporaryDirectory.appending(path: "workout")))
        super.init()
        recorder.onInterrupted = { [weak self] in self?.recordingStopped() }
        refresh()
        WCSession.default.delegate = self
        WCSession.default.activate()
    }

    var screen: Screen {
        guard let workout else { return .idle }
        if interrupted { return .interrupted }
        if cardioOver != nil { return .cardioOver }
        if workout.isFinished { return .finished }
        // 쉬는 동안에도 고칠 수 있다. 고치는 중에 다 쉬면 진동만 한다.
        if draft != nil, resting != nil || restOver { return .editing }
        if resting != nil { return .resting }
        if restOver { return .restOver }
        if workout.timer != nil, let now = workout.now, now.exercise.load == .cardio || now.exercise.id == workout.going?.exercise.id {
            return counting ? .ready : .going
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
    func finishTimer() {
        // 직접 마친 것은 알리지 않고 다음으로 간다.
        guard allowsPress else { return }
        seenTimer = nil
        act { try $0.finishTimer(now: Date()) }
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

    /// 다른 운동 때문에 끝난 기록을 다시 시작한다.
    func restart() {
        guard allowsPress else { return }
        interrupted = false
        changed()
        startRecording()
    }

    /// 화면이 바뀐 직후의 두 번째 누름은 받지 않는다. `세트 완료` 자리에 `건너뛰기`가 온다.
    private var allowsPress: Bool { Date().timeIntervalSince(shown.at) > 0.4 }

    /// 파일에 쓰지 못하면 화면도 바뀌지 않는다.
    private func act(_ change: (inout WatchBox) throws -> Void) {
        guard allowsPress else { return }
        do { try change(&box) } catch { return }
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
        if box.workout?.head.id != workout?.head.id { (interrupted, cardioOver) = (false, nil) }
        if let workout { doneCount = workout.doneCount }
        workout = box.workout
        idle = box.idle
        if draft != nil, draft?.setId != workout?.now?.set.id { draft = nil }
        followRest()
        followTimer()
        changed()
    }

    private func changed() {
        if shown.screen != screen { shown = (screen, Date()) }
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
    private func followTimer() {
        let timer = workout?.timer
        guard timer != seenTimer else { return }
        let before = seenTimer
        seenTimer = timer
        cardioHaptic?.cancel()
        counting = timer.map { $0.start > Date() } ?? false
        if timer == nil, let before, isDone(before.setId), Date() > before.end.addingTimeInterval(-1) { return cardioEnded(before) }
        guard let timer else { return }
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

    private func isDone(_ setId: String) -> Bool {
        workout?.exercises.contains { $0.sets.contains { $0.id == setId && $0.done } } ?? false
    }

    private func countEnded(_ timer: WatchWorkout.Timer) {
        guard counting, workout?.timer == timer else { return }
        counting = false
        changed()
        if Date().timeIntervalSince(timer.start) < 2 { WKInterfaceDevice.current().play(.start) }
    }

    private func timeUp(_ timer: WatchWorkout.Timer) {
        guard workout?.timer == timer else { return }
        // 파일에 쓰지 못하면 하는 중으로 남고, 다음에 앱을 볼 때 다시 적는다.
        do { try box.finishTimer(now: Date()) } catch { return }
        refresh()
        send()
    }

    private func cardioEnded(_ timer: WatchWorkout.Timer) {
        guard let exercise = workout?.exercises.first(where: { $0.sets.contains { $0.id == timer.setId } }),
              let set = exercise.sets.first(where: { $0.id == timer.setId }) else { return }
        // 앱이 멈춰 있다가 늦게 깨어난 것이면 알리지 않는다.
        guard Date().timeIntervalSince(timer.end) < 60 else { return }
        // 버티는 운동은 바로 쉬는 시간으로 넘어간다.
        let hold = exercise.load == .time
        if !hold { cardioOver = (exercise.name, set.reps / 60) }
        guard Date().timeIntervalSince(timer.end) < 2 else { return }
        buzzing?.cancel()
        buzzing = Task { [weak self] in
            for count in 1...3 {
                if count > 1 { try? await Task.sleep(for: .seconds(1), tolerance: .zero) }
                guard !Task.isCancelled, hold || self?.cardioOver != nil else { return }
                WKInterfaceDevice.current().play(.notification)
            }
        }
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

    /// 폰의 `startWatchApp`이 깨웠다.
    func startedByPhone(running: Bool) {
        interrupted = false
        recordedId = nil
        startRecording(running: running)
    }

    func recover() {
        run { [self] in
            await recorder.recover()
            recordedId = workout?.head.id
        }
    }

    /// 운동 중에 워치 앱을 직접 열어도 이어서 잰다.
    func becameActive() {
        if let timer = workout?.timer, timer.end <= Date() { timeUp(timer) }
        if workout != nil, !recorder.isRecording, !interrupted { startRecording() }
        send()
    }

    private func updateRecording() {
        let (id, saving) = (workout?.head.id, doneCount > 0)
        run { [self] in
            if recorder.isRecording, id == nil || (recordedId != nil && recordedId != id) {
                await recorder.end(saving: saving)
                recordedId = nil
            }
            if recorder.isRecording { recordedId = id }
            else if id != nil, !interrupted, WKApplication.shared().applicationState == .active { await start() }
        }
    }

    private func startRecording(running: Bool? = nil) { run { [self] in await start(running: running) } }

    /// 러닝 날은 실내 달리기로, 나머지는 근력운동으로 잰다.
    private func start(running: Bool? = nil) async {
        try? await recorder.start(running: running ?? (workout?.head.kind == "run"))
        if recorder.isRecording, recordedId == nil { recordedId = workout?.head.id }
        report()
    }

    /// 시작과 끝내기가 겹치지 않게 차례로 한다.
    private func run(_ work: @escaping @MainActor () async -> Void) {
        let before = recording
        recording = Task {
            await before?.value
            await work()
        }
    }

    private func recordingStopped() {
        guard workout != nil else { return }
        interrupted = true
        changed()
        report()
    }

    // MARK: 폰에 보내기

    private var status: [String: Any] { ["recording": recorder.isRecording, "interrupted": interrupted] }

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
