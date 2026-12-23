import HealthKit

/// 심박수와 시간을 재서 건강 앱에 근력운동이나 실내 달리기 한 건으로 저장한다. 재는 동안에는 손목을 내려도 앱이 멈추지 않는다.
@MainActor
final class Recorder: NSObject {
    /// 다른 운동이 시작돼 끝났을 때 부른다.
    var onInterrupted: () -> Void = {}

    private let store = HKHealthStore()
    private var session: HKWorkoutSession?
    private var builder: HKLiveWorkoutBuilder?

    var isRecording: Bool { session != nil }

    func start(running: Bool) async throws {
        guard session == nil else { return }
        try await store.requestAuthorization(
            toShare: [HKQuantityType.workoutType()],
            read: [HKQuantityType(.heartRate), HKQuantityType(.activeEnergyBurned), HKQuantityType.workoutType()]
        )
        guard session == nil else { return }
        let configuration = HKWorkoutConfiguration()
        configuration.activityType = running ? .running : .traditionalStrengthTraining
        configuration.locationType = .indoor
        let session = try HKWorkoutSession(healthStore: store, configuration: configuration)
        let builder = adopt(session)
        let now = Date()
        session.startActivity(with: now)
        do {
            try await builder.beginCollection(at: now)
        } catch {
            if self.session === session { clear() }
            session.end()
            throw error
        }
    }

    /// 앱이 꺼졌다가 다시 열려도 재던 것을 잇는다.
    func recover() async {
        guard session == nil, let session = try? await store.recoverActiveWorkoutSession() else { return }
        _ = adopt(session)
    }

    /// 한 세트도 하지 않았으면 건강 앱에 남기지 않는다.
    func end(saving: Bool) async {
        guard let session, let builder else { return }
        clear()
        let now = Date()
        session.stopActivity(with: now)
        if saving {
            try? await builder.endCollection(at: now)
            _ = try? await builder.finishWorkout()
        } else {
            builder.discardWorkout()
        }
        session.end()
    }

    private func adopt(_ session: HKWorkoutSession) -> HKLiveWorkoutBuilder {
        let builder = session.associatedWorkoutBuilder()
        builder.dataSource = HKLiveWorkoutDataSource(healthStore: store, workoutConfiguration: session.workoutConfiguration)
        session.delegate = self
        self.session = session
        self.builder = builder
        return builder
    }

    private func clear() {
        session = nil
        builder = nil
    }

    private func stopped(_ stopped: ObjectIdentifier) {
        // 직접 끝낸 것이면 `end`가 먼저 비운다. 남아 있으면 밖에서 끝난 것이다.
        guard let session, ObjectIdentifier(session) == stopped else { return }
        clear()
        onInterrupted()
    }
}

extension Recorder: HKWorkoutSessionDelegate {
    nonisolated func workoutSession(
        _ workoutSession: HKWorkoutSession, didChangeTo toState: HKWorkoutSessionState, from fromState: HKWorkoutSessionState, date: Date
    ) {
        guard toState == .ended || toState == .stopped else { return }
        let id = ObjectIdentifier(workoutSession)
        Task { @MainActor in self.stopped(id) }
    }

    nonisolated func workoutSession(_ workoutSession: HKWorkoutSession, didFailWithError error: Error) {
        let id = ObjectIdentifier(workoutSession)
        Task { @MainActor in self.stopped(id) }
    }
}
