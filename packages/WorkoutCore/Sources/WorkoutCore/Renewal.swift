import Foundation

/// 앱에 든 `embedded.mobileprovision`에서 만료 시각을 읽는다. 서명된 자료 안에 plist가 그대로 들어 있다.
public func profileExpiration(_ data: Data) -> Date? {
    guard let start = data.range(of: Data("<?xml".utf8)),
          let end = data.range(of: Data("</plist>".utf8), in: start.lowerBound..<data.endIndex),
          let plist = try? PropertyListSerialization.propertyList(from: data[start.lowerBound..<end.upperBound], format: nil) as? [String: Any]
    else { return nil }
    return plist["ExpirationDate"] as? Date
}

public struct RenewalReminder: Equatable, Sendable {
    public let at: Date
    public let body: String
}

/// 만료 전날 20:00과 당일 09:00. 이미 지났거나 만료된 뒤인 것은 뺀다.
public func renewalReminders(expires: Date, now: Date, calendar: Calendar) -> [RenewalReminder] {
    let time = calendar.dateComponents([.hour, .minute], from: expires)
    let clock = String(format: "%02d:%02d", time.hour!, time.minute!)
    let day = calendar.startOfDay(for: expires)
    return [(-1, 20, "내일"), (0, 9, "오늘")].compactMap { days, hour, word in
        guard let date = calendar.date(byAdding: .day, value: days, to: day),
              let at = calendar.date(bySettingHour: hour, minute: 0, second: 0, of: date), at > now, at < expires else { return nil }
        return RenewalReminder(at: at, body: "workout 앱이 \(word) \(clock)에 만료돼요. 맥에서 다시 설치하세요.")
    }
}
