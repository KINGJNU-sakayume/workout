import UserNotifications

/// 쉬는 시간이나 유산소가 끝날 때 울리는 알림 하나.
@MainActor
final class RestAlarm: NSObject, UNUserNotificationCenterDelegate {
    private let center = UNUserNotificationCenter.current()
    private let id = "rest"

    override init() {
        super.init()
        center.delegate = self
    }

    func askPermission() {
        center.requestAuthorization(options: [.alert, .sound]) { @Sendable _, _ in }
    }

    /// 같은 이름으로 예약하면 전 알림을 대신한다.
    func set(endsAt: Date?, body: String) {
        center.removeDeliveredNotifications(withIdentifiers: [id])
        guard let left = endsAt?.timeIntervalSinceNow, left > 0 else {
            center.removePendingNotificationRequests(withIdentifiers: [id])
            return
        }
        let content = UNMutableNotificationContent()
        content.body = body
        content.sound = .default
        let trigger = UNTimeIntervalNotificationTrigger(timeInterval: left, repeats: false)
        center.add(UNNotificationRequest(identifier: id, content: content, trigger: trigger))
    }

    /// 앱을 보고 있으면 화면에 이미 나오므로 소리만 낸다. 갱신 알림은 화면에 없으므로 배너도 띄운다.
    nonisolated func userNotificationCenter(
        _ center: UNUserNotificationCenter, willPresent notification: UNNotification
    ) async -> UNNotificationPresentationOptions {
        RenewalAlarm.ids.contains(notification.request.identifier) ? [.banner, .list, .sound] : .sound
    }
}
