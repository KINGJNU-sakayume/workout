import Foundation

/// 폰이 보내는 전체 모습.
public struct WatchSnapshot: Codable, Equatable, Sendable {
    public struct Idle: Codable, Equatable, Sendable {
        public let date: String
        public let title: String
        public let note: String
        /// 오늘 할 것의 이름. 옛 폰 앱이 보낸 것에는 없다.
        public var name: String?
        /// ready, rest, done. 모르는 값이 와도 운동을 받을 수 있게 글자로 둔다.
        public var state: String?
    }
    /// 클수록 새것이다.
    public let seq: Double
    public let workout: WatchWorkout?
    public let idle: Idle
    /// 폰이 파일에 쓴 워치의 체크.
    public let acked: [String]
}

public struct WatchBatch: Codable, Equatable, Sendable {
    public let workout: WatchWorkout.Head
    public var events: [WatchEvent]
}

/// 워치가 들고 있는 것. 마지막으로 받은 모습과, 폰이 아직 저장했다고 하지 않은 체크다.
public struct WatchBox: Sendable {
    private struct Saved: Codable {
        var snapshot: WatchSnapshot?
        var outgoing: [WatchBatch]
    }
    private static let file = "watch"
    private let store: DocumentStore
    private var saved: Saved
    /// 받은 모습에 보내지 못한 체크를 겹친 것.
    public private(set) var workout: WatchWorkout?

    public var outgoing: [WatchBatch] { saved.outgoing }
    public var idle: WatchSnapshot.Idle? { saved.snapshot?.idle }

    public init(directory: URL) throws {
        store = try DocumentStore(directory: directory)
        saved = Saved(snapshot: nil, outgoing: [])
        if let data = try store.readAll()[Self.file] {
            if let read = try? JSONDecoder().decode(Saved.self, from: data) { saved = read } else { try store.setAside(Self.file) }
        }
        overlay()
    }

    /// 옛것이면 받지 않고 거짓을 돌려준다.
    @discardableResult
    public mutating func receive(_ snapshot: WatchSnapshot) -> Bool {
        if let seq = saved.snapshot?.seq, snapshot.seq <= seq { return false }
        saved.snapshot = snapshot
        let acked = Set(snapshot.acked)
        saved.outgoing = saved.outgoing.compactMap { batch in
            let events = batch.events.filter { !acked.contains($0.id) }
            return events.isEmpty ? nil : WatchBatch(workout: batch.workout, events: events)
        }
        overlay()
        // 쓰지 못해도 폰이 다시 보내고, 이미 저장된 체크는 다시 보내도 한 번만 들어간다.
        try? write(saved)
        return true
    }

    public mutating func complete(now: Date) throws {
        guard let at = workout?.now, !at.needsWeight, at.exercise.load != .cardio else { return }
        try add(.complete, now) {
            $0.setId = at.set.id
            $0.weight = at.set.weight
            $0.reps = at.set.reps
            $0.exerciseId = at.exercise.id
            $0.name = at.exercise.name
            $0.load = at.exercise.load
        }
    }

    /// 지금 세트의 숫자를 바꾼다.
    public mutating func setNumbers(weight: Double?, reps: Int, now: Date) throws {
        guard let set = workout?.now?.set, set.weight != weight || set.reps != reps else { return }
        try add(.numbers, now) {
            $0.setId = set.id
            $0.weight = weight
            $0.reps = reps
        }
    }

    public mutating func extendRest(by seconds: Double, now: Date) throws {
        guard let rest = workout?.rest, rest.end > now else { return }
        try add(.rest, now) {
            $0.setId = rest.setId
            $0.endsAt = rest.endsAt + seconds * 1000
        }
    }

    public mutating func skipRest(now: Date) throws {
        guard let rest = workout?.rest else { return }
        try add(.rest, now) {
            $0.setId = rest.setId
            $0.endsAt = $0.at
        }
    }

    /// 지금의 유산소나 버티는 운동을 재기 시작한다. 경사와 속도는 정해져 있어야 한다.
    public mutating func startTimer(now: Date) throws {
        guard let at = workout?.now, at.exercise.load.isTimed, !at.needsPhone, workout?.timer == nil else { return }
        try add(.timer, now) {
            $0.setId = at.set.id
            $0.endsAt = $0.at + (at.exercise.load == .cardio ? WatchWorkout.ready : 0) + Double(at.set.reps) * 1000
        }
    }

    public mutating func extendTimer(by seconds: Double, now: Date) throws {
        guard let timer = workout?.timer, timer.pausedAt == nil, timer.end > now else { return }
        try add(.timer, now) {
            $0.setId = timer.setId
            $0.endsAt = min(timer.startedAt + 99 * 60_000, timer.endsAt + seconds * 1000)
        }
    }

    /// 세는 동안 누르면 바로 시작한다. 할 시간은 그대로다.
    public mutating func beginTimer(now: Date) throws {
        guard let timer = workout?.timer, now < timer.start else { return }
        try add(.timer, now) {
            $0.setId = timer.setId
            $0.startsAt = $0.at
            $0.endsAt = $0.at + timer.endsAt - timer.startedAt
        }
    }

    /// 세는 동안에만 취소한다.
    public mutating func cancelTimer(now: Date) throws {
        guard let timer = workout?.timer, now < timer.start else { return }
        try add(.timer, now) {
            $0.setId = timer.setId
            $0.endsAt = timer.startedAt
        }
    }

    /// 유산소만 멈춘다. 세는 동안은 취소하면 된다.
    public mutating func pauseTimer(now: Date) throws {
        guard let timer = workout?.timer, timer.pausedAt == nil, workout?.going?.exercise.load == .cardio, timer.start <= now, now < timer.end else { return }
        try add(.pause, now) { $0.setId = timer.setId }
    }

    public mutating func resumeTimer(now: Date) throws {
        guard let timer = workout?.timer, timer.pausedAt != nil else { return }
        try add(.resume, now) { $0.setId = timer.setId }
    }

    /// 시간이 다 된 것을 적는다. 오래 멈춰 있었으면 지나간 구간을 모두 적는다.
    public mutating func settleTimer(now: Date) throws {
        while let timer = workout?.timer, timer.isOver(now) {
            try endTimer(now: now)
            if workout?.timer == timer { return }
        }
    }

    /// 지금까지 한 시간만큼 적고 마친다. 구간이 남았어도 러닝 전체를 마친다.
    public mutating func finishTimer(now: Date) throws {
        try settleTimer(now: now)
        try endTimer(now: now)
    }

    /// 재고 있는 세트 하나를 끝낸다. 끝나는 시각이 지났거나 멈춰 있으면 그때 끝난 것이다.
    private mutating func endTimer(now: Date) throws {
        guard let timer = workout?.timer, let at = workout?.going else { return }
        let end = timer.reached(now)
        let hold = at.exercise.load == .time
        guard end > timer.start else { return }
        try add(.complete, end) {
            $0.setId = timer.setId
            let seconds = ($0.at - timer.startedAt) / 1000
            $0.reps = hold ? wholeSeconds(seconds) : wholeMinutes(seconds)
            $0.incline = at.set.incline
            $0.speed = at.set.speed
            $0.section = at.set.name
            $0.exerciseId = at.exercise.id
            $0.name = at.exercise.name
            $0.load = at.exercise.load
        }
    }

    /// 재던 것이 있으면 한 시간만큼 먼저 적는다.
    public mutating func end(now: Date) throws {
        guard workout != nil else { return }
        try finishTimer(now: now)
        try add(.end, now) { _ in }
    }

    /// 파일에 쓴 뒤에만 화면이 바뀐다.
    private mutating func add(_ type: WatchEvent.Kind, _ now: Date, _ fill: (inout WatchEvent) -> Void) throws {
        guard let head = workout?.head else { return }
        var event = WatchEvent(id: UUID().uuidString.lowercased(), type: type, at: (now.timeIntervalSince1970 * 1000).rounded())
        fill(&event)
        var next = saved
        if let i = next.outgoing.firstIndex(where: { $0.workout.id == head.id }) { next.outgoing[i].events.append(event) }
        else { next.outgoing.append(WatchBatch(workout: head, events: [event])) }
        try write(next)
        saved = next
        overlay()
    }

    private func write(_ saved: Saved) throws {
        try store.write(JSONEncoder().encode(saved), to: Self.file)
    }

    private mutating func overlay() {
        let received = saved.snapshot?.workout
        let events = saved.outgoing.first { $0.workout.id == received?.head.id }?.events ?? []
        workout = events.contains { $0.type == .end } ? nil : events.reduce(received) { $0?.applying($1) }
    }
}
