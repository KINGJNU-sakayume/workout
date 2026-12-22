import Foundation

/// 폰과 워치가 주고받는 휴식 한 번. 남은 초가 아니라 끝나는 시각을 담는다.
public struct RestMessage: Equatable, Sendable {
    public let setId: String
    /// 같은 휴식을 고칠 때마다 1씩 커진다. 처음은 0.
    public let revision: Int
    /// 건너뛰기는 누른 시각을 넣어 보낸다.
    public let endsAt: Date
    /// 휴식을 시작한 시각. 고쳐도 바뀌지 않아 어느 세트가 먼저인지 가릴 수 있다.
    public let startedAt: Date
    /// 처음 정한 휴식 길이(초).
    public let total: Int
    public let next: String

    /// `startedAt`을 생략하면 아직 고치지 않은 휴식으로 보고 `endsAt - total`로 정한다.
    public init(setId: String, revision: Int, endsAt: Date, startedAt: Date? = nil, total: Int, next: String) {
        self.setId = setId
        self.revision = revision
        self.endsAt = endsAt
        self.startedAt = startedAt ?? endsAt.addingTimeInterval(-Double(total))
        self.total = total
        self.next = next
    }

    public init?(dictionary: [String: Any]) {
        guard let setId = dictionary["setId"] as? String,
              let revision = dictionary["revision"] as? Int,
              let endsAt = dictionary["endsAt"] as? Double,
              let startedAt = dictionary["startedAt"] as? Double,
              let total = dictionary["total"] as? Int,
              let next = dictionary["next"] as? String
        else { return nil }
        self.init(
            setId: setId, revision: revision, endsAt: Date(timeIntervalSince1970: endsAt),
            startedAt: Date(timeIntervalSince1970: startedAt), total: total, next: next
        )
    }

    /// 시각은 1970년 기준 초(Double)다.
    public var dictionary: [String: Any] {
        [
            "setId": setId, "revision": revision, "endsAt": endsAt.timeIntervalSince1970,
            "startedAt": startedAt.timeIntervalSince1970, "total": total, "next": next,
        ]
    }
}

extension RestMessage {
    /// 번호가 크면 새것이다. 두 기기가 동시에 고쳐 번호가 같으면 둘 다 먼저 끝나는 쪽을 따른다.
    fileprivate func supersedes(_ other: RestMessage) -> Bool {
        revision > other.revision || (revision == other.revision && endsAt < other.endsAt)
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
    private var latest: [String: RestMessage] = [:]
    private var newestSet: RestMessage?

    public init() {}

    public mutating func accept(_ message: RestMessage, now: Date) -> Outcome {
        // 새 세트가 이미 시작됐으면 지난 세트의 늦은 메시지가 그 휴식을 밀어내지 못한다.
        if let newestSet, newestSet.setId != message.setId, message.startedAt < newestSet.startedAt { return .ignored }
        if let seen = latest[message.setId], !message.supersedes(seen) { return .ignored }
        latest[message.setId] = message
        newestSet = message

        if message.endsAt > now {
            current = message
            return .show
        }
        guard current?.setId == message.setId else { return .ignored }
        current = nil
        return .ended
    }
}
