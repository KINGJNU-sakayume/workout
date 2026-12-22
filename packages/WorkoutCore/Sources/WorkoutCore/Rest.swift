import Foundation

/// 폰과 워치가 주고받는 휴식 한 번. 남은 초가 아니라 끝나는 시각을 담는다.
public struct RestMessage: Equatable, Sendable {
    public let setId: String
    /// 같은 휴식을 고칠 때마다 1씩 커진다. 처음은 0.
    public let revision: Int
    /// 건너뛰기는 누른 시각을 넣어 보낸다.
    public let endsAt: Date
    /// 처음 정한 휴식 길이(초).
    public let total: Int
    public let next: String

    public init(setId: String, revision: Int, endsAt: Date, total: Int, next: String) {
        self.setId = setId
        self.revision = revision
        self.endsAt = endsAt
        self.total = total
        self.next = next
    }

    public init?(dictionary: [String: Any]) {
        guard let setId = dictionary["setId"] as? String,
              let revision = dictionary["revision"] as? Int,
              let endsAt = dictionary["endsAt"] as? Double,
              let total = dictionary["total"] as? Int,
              let next = dictionary["next"] as? String
        else { return nil }
        self.init(setId: setId, revision: revision, endsAt: Date(timeIntervalSince1970: endsAt), total: total, next: next)
    }

    /// `endsAt`은 1970년 기준 초(Double)다.
    public var dictionary: [String: Any] {
        ["setId": setId, "revision": revision, "endsAt": endsAt.timeIntervalSince1970, "total": total, "next": next]
    }
}

/// 남은 초. 올림하고 0 아래로 내려가지 않는다.
public func remainingSeconds(until end: Date, now: Date) -> Int {
    max(0, Int(end.timeIntervalSince(now).rounded(.up)))
}

/// 도착한 휴식 메시지에서 중복된 것, 오래된 것, 늦은 것을 거른다.
public struct RestInbox: Sendable {
    public enum Outcome: Equatable, Sendable { case show, ended, ignored }

    public private(set) var current: RestMessage?
    private var latestRevision: [String: Int] = [:]

    public init() {}

    public mutating func accept(_ message: RestMessage, now: Date) -> Outcome {
        if let seen = latestRevision[message.setId], message.revision <= seen { return .ignored }
        latestRevision[message.setId] = message.revision

        if message.endsAt > now {
            current = message
            return .show
        }
        guard current?.setId == message.setId else { return .ignored }
        current = nil
        return .ended
    }
}
