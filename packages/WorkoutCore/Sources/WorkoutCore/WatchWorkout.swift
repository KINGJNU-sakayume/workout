import Foundation

public enum Load: String, Codable, Sendable {
    case weight, assist, bodyweight, time
    public var weightless: Bool { self == .bodyweight || self == .time }
    public var unit: String { self == .time ? "초" : "회" }
    /// −와 +가 한 번에 바꾸는 횟수나 초.
    public var repStep: Int { self == .time ? 5 : 1 }
}

/// 워치에서 한 것 하나. 시각은 1970년 기준 밀리초다.
public struct WatchEvent: Codable, Equatable, Sendable {
    public enum Kind: String, Codable, Sendable { case complete, numbers, rest, end }
    public let id: String
    public let type: Kind
    public let at: Double
    public var setId: String?
    public var weight: Double?
    public var reps: Int?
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
    }
    public struct Exercise: Codable, Equatable, Sendable {
        public let id: String
        public let name: String
        public let load: Load
        public let step: Double
        public let rest: Int
        public let rule: Rule?
        public var sets: [SetEntry]
        public var isFinished: Bool { sets.allSatisfy(\.done) }
        var next: Int? { sets.firstIndex { !$0.done } }
    }
    public struct Rest: Codable, Equatable, Sendable {
        public let setId: String
        public var endsAt: Double
        public let total: Int
        public var end: Date { Date(timeIntervalSince1970: endsAt / 1000) }
    }
    /// 지금 할 세트.
    public struct Now: Equatable, Sendable {
        public let exercise: Exercise
        public let index: Int
        public var set: SetEntry { exercise.sets[index] }
        public var needsWeight: Bool { !exercise.load.weightless && set.weight == nil }
    }

    public let head: Head
    public var exercises: [Exercise]
    public var current: Int
    public var rest: Rest?
    /// 이미 들어 있는 워치의 체크.
    public var applied: [String]

    public var isFinished: Bool { exercises.allSatisfy(\.isFinished) }
    public var doneCount: Int { exercises.reduce(0) { $0 + $1.sets.count(where: \.done) } }

    /// 폰이 마친 운동을 다시 열어 두었으면 끝내지 않은 첫 운동의 것이다.
    public var now: Now? {
        guard exercises.indices.contains(current) else { return nil }
        guard let exercise = exercises[current].isFinished ? exercises.first(where: { !$0.isFinished }) : exercises[current],
              let index = exercise.next else { return nil }
        return Now(exercise: exercise, index: index)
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
        guard e.type != .end, let setId = e.setId, let reps = e.reps, let at = find(setId) else { return }
        guard !exercises[at.exercise].sets[at.set].done else { return }
        let here = at.exercise == current || exercises[current].isFinished
        let isNext = exercises[at.exercise].next == at.set
        let set = exercises[at.exercise].sets[at.set]
        if set.weight != e.weight || set.reps != reps { setNumbers(at, weight: e.weight, reps: reps) }
        guard e.type == .complete else { return }
        if here, isNext {
            current = at.exercise
            complete(at, at: e.at)
        } else {
            markDone(at)
        }
    }

    private func find(_ setId: String) -> (exercise: Int, set: Int)? {
        for (i, exercise) in exercises.enumerated() {
            if let set = exercise.sets.firstIndex(where: { $0.id == setId }) { return (i, set) }
        }
        return nil
    }

    private mutating func setNumbers(_ at: (exercise: Int, set: Int), weight: Double?, reps: Int) {
        let weight = weight.map { max(0, $0) }
        // 비어 있던 무게를 정하면 비어 있는 다른 세트에도 넣는다.
        if exercises[at.exercise].sets[at.set].weight == nil {
            for i in exercises[at.exercise].sets.indices {
                let set = exercises[at.exercise].sets[i]
                if !set.done, set.weight == nil { exercises[at.exercise].sets[i].weight = weight }
            }
        }
        exercises[at.exercise].sets[at.set].weight = weight
        exercises[at.exercise].sets[at.set].reps = max(1, reps)
    }

    private mutating func complete(_ at: (exercise: Int, set: Int), at time: Double) {
        let exercise = exercises[at.exercise]
        guard exercise.load.weightless || exercise.sets[at.set].weight != nil else { return }
        exercises[at.exercise].sets[at.set].done = true
        adjust(at)
        guard let unfinished = exercises.firstIndex(where: { !$0.isFinished }) else { return rest = nil }
        if exercises[at.exercise].isFinished { current = unfinished }
        rest = Rest(setId: exercise.sets[at.set].id, endsAt: time + Double(exercise.rest) * 1000, total: exercise.rest)
    }

    private mutating func markDone(_ at: (exercise: Int, set: Int)) {
        exercises[at.exercise].sets[at.set].done = true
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

/// 40, 22.5처럼 필요한 자리까지만 쓴다.
public func weightText(_ weight: Double) -> String {
    weight == weight.rounded() ? "\(Int(weight))" : "\(weight)"
}
