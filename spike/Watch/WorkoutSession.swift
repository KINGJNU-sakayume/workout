import Foundation
import HealthKit
import Observation
import WatchKit
import WorkoutCore

@MainActor @Observable
final class WorkoutSession: NSObject {
    enum Phase: Equatable { case idle, lifting, resting(RestMessage), restOver(RestMessage), interrupted }

    private(set) var phase: Phase = .idle { didSet { EventLog.write("phase \(phase.name) recording=\(isRecording)") } }
    @ObservationIgnored var onInterrupted: (() -> Void)?
    /// 워치에서 +10초나 건너뛰기를 눌러 휴식이 바뀌었을 때 부른다.
    @ObservationIgnored var onLocalChange: ((RestMessage) -> Void)?

    @ObservationIgnored private let store = HKHealthStore()
    @ObservationIgnored private var session: HKWorkoutSession?
    @ObservationIgnored private var builder: HKLiveWorkoutBuilder?
    @ObservationIgnored private var inbox = RestInbox()
    @ObservationIgnored private var hapticTask: Task<Void, Never>?
    @ObservationIgnored private var isStarting = false

    func start() async throws {
        guard session == nil, !isStarting else { return }
        isStarting = true
        defer { isStarting = false }

        try await store.requestAuthorization(
            toShare: [HKQuantityType.workoutType()],
            read: [HKQuantityType(.heartRate), HKQuantityType(.activeEnergyBurned), HKQuantityType.workoutType()]
        )

        let configuration = HKWorkoutConfiguration()
        configuration.activityType = .traditionalStrengthTraining
        configuration.locationType = .indoor
        let session = try HKWorkoutSession(healthStore: store, configuration: configuration)
        let builder = session.associatedWorkoutBuilder()
        builder.dataSource = HKLiveWorkoutDataSource(healthStore: store, workoutConfiguration: configuration)
        session.delegate = self
        self.session = session
        self.builder = builder

        let now = Date()
        session.startActivity(with: now)
        do {
            try await builder.beginCollection(at: now)
        } catch {
            self.session = nil
            self.builder = nil
            session.end()
            throw error
        }
        // 시작하는 동안 이미 휴식이 도착했으면 그 화면을 그대로 둔다.
        if self.session === session, phase == .idle || phase == .interrupted { phase = .lifting }
    }

    func receive(_ message: RestMessage) {
        let outcome = inbox.accept(message, now: Date())
        EventLog.write("receive rev=\(message.revision) left=\(message.endsAt.timeIntervalSinceNow) outcome=\(outcome) recording=\(isRecording)")
        guard phase != .interrupted else { return }
        switch outcome {
        case .show:
            phase = .resting(message)
            scheduleHaptic(for: message)
        case .ended:
            hapticTask?.cancel()
            phase = phaseBetweenRests
        case .ignored:
            break
        }
    }

    func extendRest(by seconds: TimeInterval) {
        changeRest { $0.endsAt.addingTimeInterval(seconds) }
    }

    func skipRest() {
        changeRest { _ in Date() }
    }

    func dismissRestOver() {
        guard case .restOver = phase else { return }
        phase = phaseBetweenRests
    }

    /// 건강 앱에 운동 한 건으로 저장한다.
    func end() async throws {
        guard let session, let builder else { return }
        hapticTask?.cancel()
        self.session = nil
        self.builder = nil
        phase = .idle
        defer { session.end() }

        let now = Date()
        session.stopActivity(with: now)
        try await builder.endCollection(at: now)
        try await builder.finishWorkout()
    }

    var isRecording: Bool { session != nil }

    private var phaseBetweenRests: Phase { session == nil ? .idle : .lifting }

    private func changeRest(_ newEnd: (RestMessage) -> Date) {
        guard case .resting(let rest) = phase else { return }
        let changed = RestMessage(
            setId: rest.setId, revision: rest.revision + 1, endsAt: newEnd(rest), startedAt: rest.startedAt,
            total: rest.total, next: rest.next
        )
        receive(changed)
        onLocalChange?(changed)
    }

    private func scheduleHaptic(for message: RestMessage) {
        hapticTask?.cancel()
        hapticTask = Task { [weak self] in
            while message.endsAt > Date() {
                try? await Task.sleep(for: .seconds(message.endsAt.timeIntervalSinceNow), tolerance: .zero)
                if Task.isCancelled { return EventLog.write("haptic cancelled") }
            }
            EventLog.write("haptic woke late=\(Date().timeIntervalSince(message.endsAt)) recording=\(self?.isRecording ?? false)")
            guard let self, !Task.isCancelled, self.phase == .resting(message) else { return }
            self.phase = .restOver(message)
            // 앱이 멈춰 있다가 늦게 깨어난 것이면 진동하지 않는다. 손목을 올릴 때의 뒤늦은 진동을 성공으로 잘못 세지 않게 한다.
            guard Date().timeIntervalSince(message.endsAt) < 2 else { return }
            // 확인을 누르거나 새 휴식이 오면 남은 진동은 멈춘다.
            for count in 1...3 {
                if count > 1 { try? await Task.sleep(for: .seconds(1), tolerance: .zero) }
                guard !Task.isCancelled, self.phase == .restOver(message) else { return EventLog.write("haptic stopped before \(count)") }
                WKInterfaceDevice.current().play(.notification)
                EventLog.write("haptic play \(count)")
            }
        }
    }

    private func sessionStopped(_ stopped: ObjectIdentifier) {
        // 직접 끝낸 운동이면 `end()`가 session을 먼저 비운다. 남아 있으면 밖에서 끝난 것이다.
        guard let session, ObjectIdentifier(session) == stopped else { return }
        hapticTask?.cancel()
        self.session = nil
        self.builder = nil
        phase = .interrupted
        onInterrupted?()
    }

    #if DEBUG
    /// 시뮬레이터에서 화면을 캡처할 때만 쓴다.
    func preview(_ phase: Phase) { self.phase = phase }
    #endif
}

extension WorkoutSession: HKWorkoutSessionDelegate {
    nonisolated func workoutSession(
        _ workoutSession: HKWorkoutSession, didChangeTo toState: HKWorkoutSessionState,
        from fromState: HKWorkoutSessionState, date: Date
    ) {
        Task { @MainActor in EventLog.write("session \(fromState.rawValue)->\(toState.rawValue)") }
        guard toState == .ended || toState == .stopped else { return }
        let id = ObjectIdentifier(workoutSession)
        Task { @MainActor in self.sessionStopped(id) }
    }

    /// 다른 앱이 운동을 시작하면 `errorAnotherWorkoutSessionStarted`로 불린다.
    nonisolated func workoutSession(_ workoutSession: HKWorkoutSession, didFailWithError error: Error) {
        let code = (error as NSError).code
        Task { @MainActor in EventLog.write("session error code=\(code)") }
        let id = ObjectIdentifier(workoutSession)
        Task { @MainActor in self.sessionStopped(id) }
    }
}

private extension WorkoutSession.Phase {
    var name: String {
        switch self {
        case .idle: "idle"
        case .lifting: "lifting"
        case .resting: "resting"
        case .restOver: "restOver"
        case .interrupted: "interrupted"
        }
    }
}
