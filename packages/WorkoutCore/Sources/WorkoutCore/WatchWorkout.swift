import Foundation

public enum Load: String, Codable, Sendable {
    case weight, assist, bodyweight, time, cardio
    public var weightless: Bool { self == .bodyweight || self == .time || self == .cardio }
    /// 시간을 재며 하는 운동.
    public var isTimed: Bool { self == .time || self == .cardio }
    public var unit: String { self == .time ? "초" : self == .cardio ? "분" : "회" }
    /// −와 +가 한 번에 바꾸는 횟수나 초.
    public var repStep: Int { self == .time ? 5 : self == .cardio ? 60 : 1 }
    /// 유산소의 시간은 초로 담고 분으로 쓴다.
    public func shown(_ reps: Int) -> Int { self == .cardio ? reps / 60 : reps }
    public func clamped(_ reps: Int) -> Int { self == .cardio ? wholeMinutes(Double(reps)) : max(1, reps) }
}

/// 워치에서 한 것 하나. 시각은 1970년 기준 밀리초다.
public struct WatchEvent: Codable, Equatable, Sendable {
    public enum Kind: String, Codable, Sendable { case complete, numbers, rest, timer, end }
    public let id: String
    public let type: Kind
    public let at: Double
    public var setId: String?
    public var weight: Double?
    public var reps: Int?
    public var incline: Double?
    public var speed: Double?
    /// 유산소의 3초를 세다가 바로 시작한 시각.
    public var startsAt: Double?
    public var endsAt: Double?
    public var exerciseId: String?
    public var name: String?
    public var load: Load?
}

/// 폰의 운동. 규칙은 app/web/src/domain/workout.ts와 watch.ts에 있는 것과 같다.
public struct WatchWorkout: Codable, Equatable, Sendable {
    public struct Head: Codable, Equatable, Sendable {
        public let id: String
        public let planId: String?
        /// 러닝 날이면 `run`이다.
        public var kind: String?
        public let routineId: String
        public let routineName: String
        public let date: String
        public let startedAt: String
        public let gym: String
    }
    public struct Rule: Codable, Equatable, Sendable { let set: Int; let below: Int; let weight: Double; let reps: Int }
    public struct SetEntry: Codable, Equatable, Sendable {
        public let id: String
        public var weight: Double?
        public var reps: Int
        public var done: Bool
        public var incline: Double?
        public var speed: Double?
    }
    public struct Exercise: Codable, Equatable, Sendable {
        public let id: String
        public let name: String
        public let load: Load
        public let step: Double
        public let rest: Int
        public let rule: Rule?
        /// 유산소가 시간 말고 더 쓰는 값.
        public var fields: [String]?
        public var sets: [SetEntry]
        public var isFinished: Bool { sets.allSatisfy(\.done) }
        var next: Int? { sets.firstIndex { !$0.done } }
        /// 끝낸 뒤 폰이 거리를 묻는다.
        var asksDistance: Bool { fields?.contains("distance") ?? false }
        func isMissing(_ set: SetEntry) -> Bool {
            (fields?.contains("incline") ?? false) && set.incline == nil || (fields?.contains("speed") ?? false) && set.speed == nil
        }
    }
    public struct Rest: Codable, Equatable, Sendable {
        public let setId: String
        public var endsAt: Double
        public let total: Int
        public var end: Date { Date(timeIntervalSince1970: endsAt / 1000) }
    }
    /// 재고 있는 유산소나 버티는 운동. 유산소는 3초를 세는 동안 `startedAt`이 아직 오지 않았다.
    public struct Timer: Codable, Equatable, Sendable {
        public let setId: String
        public let startedAt: Double
        public var endsAt: Double
        public var start: Date { Date(timeIntervalSince1970: startedAt / 1000) }
        public var end: Date { Date(timeIntervalSince1970: endsAt / 1000) }
        public var length: Double { (endsAt - startedAt) / 1000 }
    }
    /// 지금 할 세트.
    public struct Now: Equatable, Sendable {
        public let exercise: Exercise
        public let index: Int
        public var set: SetEntry { exercise.sets[index] }
        public var needsWeight: Bool { !exercise.load.weightless && set.weight == nil }
        /// 경사나 속도를 폰에서 정해야 시작할 수 있다.
        public var needsPhone: Bool { exercise.isMissing(set) }
        /// 10%, 5.0km/h
        public var cardioText: String {
            [set.incline.map { "\(weightText($0))%" }, set.speed.map { String(format: "%.1fkm/h", $0) }].compactMap { $0 }.joined(separator: ", ")
        }
    }

    public let head: Head
    public var exercises: [Exercise]
    public var current: Int
    public var rest: Rest?
    public var timer: Timer?
    /// 이미 들어 있는 워치의 체크.
    public var applied: [String]

    public var isFinished: Bool { exercises.allSatisfy(\.isFinished) }
    public var doneCount: Int { exercises.reduce(0) { $0 + $1.sets.count(where: \.done) } }
    /// 유산소를 뺀 세트의 수.
    public var doneSets: Int { exercises.filter { $0.load != .cardio }.reduce(0) { $0 + $1.sets.count(where: \.done) } }

    /// 폰이 마친 운동을 다시 열어 두었으면 끝내지 않은 첫 운동의 것이다.
    public var now: Now? {
        guard exercises.indices.contains(current) else { return nil }
        guard let exercise = exercises[current].isFinished ? exercises.first(where: { !$0.isFinished }) : exercises[current],
              let index = exercise.next else { return nil }
        return Now(exercise: exercise, index: index)
    }

    /// 재고 있는 운동과 자리.
    public var going: Now? {
        guard let timer, let at = find(timer.setId) else { return nil }
        return Now(exercise: exercises[at.exercise], index: at.set)
    }

    /// 쉬고 있는 세트의 운동과 자리.
    public var resting: Now? {
        guard let rest, let at = find(rest.setId) else { return nil }
        return Now(exercise: exercises[at.exercise], index: at.set)
    }

    public var nextText: String {
        guard let now else { return "" }
        let continues = now.exercise.sets.contains { $0.id == rest?.setId }
        if now.index > 0, !continues { return "다음 \(now.exercise.name), \(now.index + 1)세트부터" }
        if now.exercise.load == .cardio {
            return "다음 " + [now.cardioText, "\(now.set.reps / 60)분"].filter { !$0.isEmpty }.joined(separator: ", ")
        }
        return "다음 \(now.set.weight.map { "\(weightText($0))kg " } ?? "")\(now.set.reps)\(now.exercise.load.unit)"
    }

    public func applying(_ event: WatchEvent) -> WatchWorkout {
        guard !applied.contains(event.id) else { return self }
        var next = self
        next.change(event)
        next.applied.append(event.id)
        return next
    }

    private mutating func change(_ e: WatchEvent) {
        if e.type == .rest {
            guard let end = e.endsAt, rest?.setId == e.setId else { return }
            if end <= e.at { rest = nil } else { rest?.endsAt = end }
            return
        }
        guard e.type != .end, let setId = e.setId else { return }
        guard let at = find(setId) else { return revive(e, setId) }
        guard !exercises[at.exercise].sets[at.set].done else { return }
        if e.type == .timer {
            if let end = e.endsAt { setTimer(at, now: e.at, endsAt: end, startsAt: e.startsAt) }
            return
        }
        guard let reps = e.reps else { return }
        if exercises[at.exercise].load == .cardio {
            if e.type == .complete, exercises[current].isFinished { current = at.exercise }
            exercises[at.exercise].sets[at.set].reps = wholeMinutes(Double(reps))
            if e.type == .complete { completeCardio(at) }
            return
        }
        let here = at.exercise == current || exercises[current].isFinished
        let isNext = exercises[at.exercise].next == at.set
        let set = exercises[at.exercise].sets[at.set]
        if set.weight != e.weight || set.reps != reps { setNumbers(at, weight: e.weight, reps: reps, only: e.type == .complete) }
        guard e.type == .complete else { return }
        if here, isNext {
            current = at.exercise
            complete(at, at: e.at)
        } else {
            markDone(at)
        }
    }

    /// 폰에서 뺀 세트를 워치가 이미 마쳤으면 마친 세트로 되살린다.
    private mutating func revive(_ e: WatchEvent, _ setId: String) {
        guard e.type == .complete, let reps = e.reps,
              let i = exercises.firstIndex(where: { $0.id == e.exerciseId && $0.load != .cardio }) else { return }
        let place = (exercises[i].sets.lastIndex(where: \.done) ?? -1) + 1
        exercises[i].sets.insert(SetEntry(id: setId, weight: e.weight, reps: max(1, reps), done: true), at: place)
    }

    /// 유산소를 시작하면 먼저 세는 시간(밀리초). 버티는 운동은 바로 시작한다.
    static let ready = 3000.0

    /// 재기 시작하거나 끝나는 시각을 바꾼다. 한 번에 하나만 잰다. 시작하는 시각까지 당기면 취소한 것이다.
    private mutating func setTimer(_ at: (exercise: Int, set: Int), now: Double, endsAt: Double, startsAt: Double?) {
        let exercise = exercises[at.exercise]
        let set = exercise.sets[at.set]
        let hold = exercise.load == .time
        guard hold || exercise.load == .cardio else { return }
        if let timer, timer.setId != set.id { return }
        // 폰에서 막 취소한 뒤의 `바로 시작`이어도 다시 세지 않는다.
        let startedAt = min(timer?.startedAt ?? now + (hold ? 0 : Self.ready), startsAt ?? .infinity)
        if endsAt <= startedAt { return timer = nil }
        if timer == nil {
            guard !exercise.isMissing(set) else { return }
            rest = nil
            current = at.exercise
        }
        timer = Timer(setId: set.id, startedAt: startedAt, endsAt: endsAt)
        let seconds = (endsAt - startedAt) / 1000
        exercises[at.exercise].sets[at.set].reps = hold ? wholeSeconds(seconds) : wholeMinutes(seconds)
    }

    /// 쉬는 시간 없이 다음 운동으로 간다. 거리를 묻는 운동이면 폰이 그 자리에 있는다.
    private mutating func completeCardio(_ at: (exercise: Int, set: Int)) {
        exercises[at.exercise].sets[at.set].done = true
        stopTimer(at)
        guard at.exercise == current, !exercises[at.exercise].asksDistance else { return }
        guard let unfinished = exercises.firstIndex(where: { !$0.isFinished }) else { return rest = nil }
        current = unfinished
    }

    private mutating func stopTimer(_ at: (exercise: Int, set: Int)) {
        if timer?.setId == exercises[at.exercise].sets[at.set].id { timer = nil }
    }

    private func find(_ setId: String) -> (exercise: Int, set: Int)? {
        for (i, exercise) in exercises.enumerated() {
            if let set = exercise.sets.firstIndex(where: { $0.id == setId }) { return (i, set) }
        }
        return nil
    }

    /// 바꾼 값은 아래의 아직 하지 않은 세트에도 이어진다. `only`면 그 세트만 바꾼다.
    private mutating func setNumbers(_ at: (exercise: Int, set: Int), weight: Double?, reps: Int, only: Bool) {
        let weight = weight.map { max(0, $0) }
        let reps = max(1, reps)
        let from = exercises[at.exercise].sets[at.set]
        if !only {
            for i in exercises[at.exercise].sets.indices where i > at.set && !exercises[at.exercise].sets[i].done {
                if weight != from.weight { exercises[at.exercise].sets[i].weight = weight }
                if reps != from.reps { exercises[at.exercise].sets[i].reps = reps }
            }
        }
        // 비어 있던 무게를 정하면 비어 있는 다른 세트에도 넣는다.
        if exercises[at.exercise].sets[at.set].weight == nil {
            for i in exercises[at.exercise].sets.indices {
                let set = exercises[at.exercise].sets[i]
                if !set.done, set.weight == nil { exercises[at.exercise].sets[i].weight = weight }
            }
        }
        exercises[at.exercise].sets[at.set].weight = weight
        exercises[at.exercise].sets[at.set].reps = reps
    }

    private mutating func complete(_ at: (exercise: Int, set: Int), at time: Double) {
        let exercise = exercises[at.exercise]
        guard exercise.load.weightless || exercise.sets[at.set].weight != nil else { return }
        exercises[at.exercise].sets[at.set].done = true
        stopTimer(at)
        adjust(at)
        guard let unfinished = exercises.firstIndex(where: { !$0.isFinished }) else { return rest = nil }
        if exercises[at.exercise].isFinished { current = unfinished }
        rest = Rest(setId: exercise.sets[at.set].id, endsAt: time + Double(exercise.rest) * 1000, total: exercise.rest)
    }

    private mutating func markDone(_ at: (exercise: Int, set: Int)) {
        exercises[at.exercise].sets[at.set].done = true
        stopTimer(at)
        guard let unfinished = exercises.firstIndex(where: { !$0.isFinished }) else { return rest = nil }
        if at.exercise == current, exercises[current].isFinished { current = unfinished }
    }

    /// 목표를 못 채우면 남은 세트를 쉬운 쪽으로만 바꾼다.
    private mutating func adjust(_ at: (exercise: Int, set: Int)) {
        let exercise = exercises[at.exercise]
        guard let rule = exercise.rule, rule.set == at.set + 1, exercise.sets[at.set].reps < rule.below else { return }
        let weight = exercise.load.weightless ? nil : rule.weight
        let left = exercise.sets.filter { !$0.done }
        guard !left.isEmpty, left.allSatisfy({ set in
            if let weight, let from = set.weight, weight != from { return exercise.load == .assist ? weight > from : weight < from }
            return rule.reps < set.reps
        }) else { return }
        for i in exercise.sets.indices where !exercise.sets[i].done {
            exercises[at.exercise].sets[i].weight = weight
            exercises[at.exercise].sets[i].reps = rule.reps
        }
    }
}

/// 초를 1~99분의 초로 맞춘다. 1분이 안 됐으면 1분이다.
func wholeMinutes(_ seconds: Double) -> Int {
    Int(min(99, max(1, (seconds / 60).rounded()))) * 60
}

func wholeSeconds(_ seconds: Double) -> Int { max(1, Int(seconds.rounded())) }

/// 40, 22.5처럼 필요한 자리까지만 쓴다.
public func weightText(_ weight: Double) -> String {
    weight == weight.rounded() ? "\(Int(weight))" : "\(weight)"
}
