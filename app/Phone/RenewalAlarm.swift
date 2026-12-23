import UserNotifications
import WorkoutCore

/// 무료 계정으로 설치한 앱이 만료되기 전에 알린다. 앱을 열 때마다 다시 예약해 새로 설치한 날짜를 따른다.
@MainActor
enum RenewalAlarm {
    nonisolated static let ids = ["renewal-0", "renewal-1"]

    /// 폰 앱과 그 안의 워치 앱 중 먼저 만료되는 시각. 시뮬레이터처럼 서명 파일이 없으면 없다.
    static func expiration() -> Date? {
        [Bundle.main.bundleURL, Bundle.main.bundleURL.appending(path: "Watch/WorkoutWatch.app")]
            .compactMap { try? Data(contentsOf: $0.appending(path: "embedded.mobileprovision")) }
            .compactMap(profileExpiration).min()
    }

    /// 만료 시각을 돌려준다.
    static func set(on: Bool) -> Date? {
        let expires = expiration()
        let reminders = on ? expires.map { renewalReminders(expires: $0, now: Date(), calendar: .current) } ?? [] : []
        let center = UNUserNotificationCenter.current()
        center.removePendingNotificationRequests(withIdentifiers: ids)
        center.removeDeliveredNotifications(withIdentifiers: ids)
        for (id, reminder) in zip(ids, reminders) {
            let content = UNMutableNotificationContent()
            content.body = reminder.body
            content.sound = .default
            let trigger = UNTimeIntervalNotificationTrigger(timeInterval: max(1, reminder.at.timeIntervalSinceNow), repeats: false)
            center.add(UNNotificationRequest(identifier: id, content: content, trigger: trigger))
        }
        return expires
    }
}
