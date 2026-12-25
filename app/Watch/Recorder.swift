import HealthKit
import WorkoutCore

/// 심박수, 거리, 시간을 재서 건강 앱에 저장한다. 재는 동안에는 손목을 내려도 앱이 멈추지 않는다.
/// 한 번에 하나만 잴 수 있어, 종류가 바뀌면 앞의 것을 끝내고 새로 시작한다.
@MainActor
final class Recorder: NSObject {
    /// 다른 운동이 시작돼 끝났을 때 부른다. 그때까지 잰 것에 적을 것을 돌려받는다.
    var onInterrupted: () -> Facts? = { nil }

    private let store = HKHealthStore()
    private var session: HKWorkoutSession?
    private var builder: HKLiveWorkoutBuilder?
    private var starting = false
    private var paused = false
    /// 마지막으로 남긴 구간이 끝난 때.
    private var marked: Date?
    /// 앱이 꺼졌다 켜져 다시 찾은 것.
    private var recovered = false

    private static let share: Set<HKSampleType> = [HKQuantityType.workoutType()]
    private static let read: Set<HKObjectType> = [
        HKQuantityType.workoutType(), HKQuantityType(.heartRate), HKQuantityType(.activeEnergyBurned), HKQuantityType(.basalEnergyBurned),
        HKQuantityType(.stepCount), HKQuantityType(.distanceWalkingRunning), HKQuantityType(.distanceCycling),
        HKQuantityType(.runningSpeed), HKQuantityType(.runningPower), HKQuantityType(.runningStrideLength),
        HKQuantityType(.runningGroundContactTime), HKQuantityType(.runningVerticalOscillation),
    ]

    var isRecording: Bool { session != nil }
    var measure: Measure? { session.map { Measure($0.workoutConfiguration.activityType) } }

    /// 새로 읽을 것이 생겼으면 화면을 볼 때 묻는다.
    func askPermission() async { try? await store.requestAuthorization(toShare: Self.share, read: Self.read) }

    func start(_ measure: Measure, at date: Date = .now) async throws {
        guard session == nil else { return }
        // 저장은 이미 허락했으면 새로 읽을 것 때문에 기다리지 않는다. 손목을 내리고 있으면 답할 수 없다.
        if store.authorizationStatus(for: HKQuantityType.workoutType()) == .notDetermined {
            try await store.requestAuthorization(toShare: Self.share, read: Self.read)
        }
        guard session == nil else { return }
        starting = true
        defer { starting = false }
        let session = try HKWorkoutSession(healthStore: store, configuration: measure.configuration())
        let builder = adopt(session)
        session.startActivity(with: date)
        do {
            try await builder.beginCollection(at: date)
            // 배경에 있으면 오류 없이 바로 끝난다.
            for _ in 0..<100 where session.state == .notStarted || session.state == .prepared { try await Task.sleep(for: .milliseconds(50)) }
            guard session.state == .running else { throw HKError(.errorBackgroundWorkoutSessionNotAllowed) }
        } catch {
            if self.session === session { clear() }
            builder.discardWorkout()
            session.end()
            throw error
        }
    }

    /// 재던 것을 `date`에서 끝내고 다른 종류로 이어 잰다. 앞의 것을 멈추기만 한 채 새로 시작해야 그동안 앱이 멈추지 않는다.
    /// 앱이 배경에 있을 때 부르면 안 된다. 새로 시작하지 못하고 앞의 것도 이미 멈춰 있다.
    func change(to measure: Measure, at date: Date, saving: Facts?) async throws {
        guard let old = take() else { return try await start(measure, at: date) }
        let end = old.stop(at: date)
        var failure: Error?
        for attempt in 0..<3 {
            if attempt > 0 { try? await Task.sleep(for: .seconds(1)) }
            do {
                try await start(measure, at: end)
                failure = nil
                break
            } catch { failure = error }
        }
        await old.finish(at: end, saving: saving)
        if let failure { throw failure }
    }

    /// 멈춘 동안은 건강 앱의 운동 시간에 들어가지 않는다.
    func setPaused(_ wanted: Bool) async {
        guard let session, let builder, wanted != paused else { return }
        paused = wanted
        let now = Date()
        wanted ? session.pause() : session.resume()
        // 다시 찾은 것은 멈춤과 계속이 저장되지 않는다(watchOS 27.3). 그대로 두면 계속한 뒤의 시간이 빠진다.
        guard recovered else { return }
        try? await Task.sleep(for: .milliseconds(500))
        let type: HKWorkoutEventType = wanted ? .pause : .resume
        let known = builder.workoutEvents.last { $0.type == .pause || $0.type == .resume }
        guard known?.type != type else { return }
        try? await builder.addWorkoutEvents([HKWorkoutEvent(type: type, dateInterval: DateInterval(start: now, duration: 0), metadata: nil)])
    }

    /// 끝난 구간을 이름, 속도와 함께 남긴다. 멈춘 시간이 있어도 앞 구간이 끝난 때부터다.
    func mark(_ sections: [WatchWorkout.Section]) async {
        guard let session, let builder else { return }
        let events = sections.map { section in
            let start = max(marked ?? section.start, session.startDate ?? section.start)
            marked = section.end
            var about: [String: Any] = ["workoutSection": section.set.name ?? ""]
            about["workoutSpeedKmh"] = section.set.speed
            return HKWorkoutEvent(type: .segment, dateInterval: DateInterval(start: min(start, section.end), end: section.end), metadata: about)
        }
        try? await builder.addWorkoutEvents(events)
    }

    /// 앱이 꺼졌다가 다시 열려도 재던 것을 잇는다.
    func recover() async {
        guard session == nil, let session = try? await store.recoverActiveWorkoutSession() else { return }
        _ = adopt(session)
        recovered = true
    }

    /// 한 것이 없으면(`saving`이 없으면) 건강 앱에 남기지 않는다. 이미 끝난 운동이면 끝난 시각까지만 남긴다.
    func end(at date: Date = .now, saving: Facts?) async {
        guard let old = take() else { return }
        await old.finish(at: old.stop(at: date), saving: saving)
    }

    typealias Facts = WatchWorkout.Facts

    private struct Piece {
        let session: HKWorkoutSession
        let builder: HKLiveWorkoutBuilder

        @MainActor func stop(at date: Date) -> Date {
            let end = max(min(date, .now), session.startDate ?? .distantPast)
            session.stopActivity(with: end)
            return end
        }

        @MainActor func finish(at end: Date, saving: Facts?) async {
            if let saving {
                try? await builder.addMetadata((saving.texts as [String: Any]).merging(saving.numbers) { $1 })
                try? await builder.endCollection(at: end)
                _ = try? await builder.finishWorkout()
            } else {
                builder.discardWorkout()
            }
            session.end()
        }
    }

    /// 먼저 비워 두면 뒤따라 오는 끝났다는 알림을 다른 운동 때문이라고 보지 않는다.
    private func take() -> Piece? {
        guard let session, let builder else { return nil }
        clear()
        return Piece(session: session, builder: builder)
    }

    private func adopt(_ session: HKWorkoutSession) -> HKLiveWorkoutBuilder {
        let builder = session.associatedWorkoutBuilder()
        let configuration = session.workoutConfiguration
        let source = HKLiveWorkoutDataSource(healthStore: store, workoutConfiguration: configuration)
        for type in Measure(configuration.activityType).collected { source.enableCollection(for: HKQuantityType(type), predicate: nil) }
        builder.dataSource = source
        session.delegate = self
        self.session = session
        self.builder = builder
        paused = session.state == .paused
        recovered = false
        marked = nil
        return builder
    }

    private func clear() {
        session = nil
        builder = nil
    }

    private func stopped(_ stopped: ObjectIdentifier) {
        // 직접 끝낸 것이면 `take`가 먼저 비운다. 남아 있으면 밖에서 끝난 것이다. 시작하는 중이면 `start`가 안다.
        guard let session, ObjectIdentifier(session) == stopped, !starting, let old = take() else { return }
        let saving = onInterrupted()
        Task { await old.finish(at: session.endDate ?? .now, saving: saving) }
    }
}

extension Measure {
    /// 심박수와 소비 열량 말고 더 모으는 것. 기기가 재지 못하는 것은 비어 있다.
    fileprivate var collected: [HKQuantityTypeIdentifier] {
        switch self {
        case .strength: [.basalEnergyBurned]
        case .cycle: [.basalEnergyBurned, .distanceCycling]
        case .walk: [.basalEnergyBurned, .distanceWalkingRunning, .stepCount]
        case .run: [.basalEnergyBurned, .distanceWalkingRunning, .stepCount, .runningSpeed, .runningPower, .runningStrideLength,
                    .runningGroundContactTime, .runningVerticalOscillation]
        }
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
