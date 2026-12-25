import UserNotifications

/// 쉬는 시간과, 재고 있는 운동이 끝날 때 울리는 알림. 종류마다 따로 건다.
@MainActor
final class RestAlarm: NSObject, UNUserNotificationCenterDelegate {
    private let center = UNUserNotificationCenter.current()
    enum Kind: String { case rest, timer }

    override init() {
        super.init()
        center.delegate = self
    }

    func askPermission() {
        center.requestAuthorization(options: [.alert, .sound]) { @Sendable _, _ in }
    }

    struct Alarm { let date: Date; let body: String }
    /// 구간 러닝에서 미리 거는 알림의 최대 수. iOS는 앱마다 64개까지만 둔다.
    private static let most = 40

    /// 구간 러닝이면 구간마다 하나씩 건다. 앞서 건 것은 모두 대신한다.
    func set(_ kind: Kind, _ alarms: [Alarm]) {
        let ids = [kind.rawValue] + (1..<Self.most).map { "\(kind.rawValue)-\($0)" }
        center.removeDeliveredNotifications(withIdentifiers: ids)
        center.removePendingNotificationRequests(withIdentifiers: ids)
        for (id, alarm) in zip(ids, alarms) {
            let left = alarm.date.timeIntervalSinceNow
            guard left > 0 else { continue }
            let content = UNMutableNotificationContent()
            content.body = alarm.body
            content.sound = .default
            let trigger = UNTimeIntervalNotificationTrigger(timeInterval: left, repeats: false)
            center.add(UNNotificationRequest(identifier: id, content: content, trigger: trigger))
        }
    }

    /// 앱을 보고 있으면 화면에 이미 나오므로 소리만 낸다. 갱신 알림은 화면에 없으므로 배너도 띄운다.
    nonisolated func userNotificationCenter(
        _ center: UNUserNotificationCenter, willPresent notification: UNNotification
    ) async -> UNNotificationPresentationOptions {
        RenewalAlarm.ids.contains(notification.request.identifier) ? [.banner, .list, .sound] : .sound
    }
}
