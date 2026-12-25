import HealthKit
import os
import UIKit
import WatchConnectivity
import WebKit
import WorkoutCore

/// 웹과 워치 사이에서 글을 나른다. 운동 규칙과 저장은 웹이 맡는다.
/// 받은 체크를 잃어도 된다. 폰이 파일에 썼다고 답할 때까지 워치가 다시 보낸다.
@MainActor
final class PhoneLink: NSObject {
    static let shared = PhoneLink()

    private let health = HKHealthStore()
    /// 운동 내용은 남기지 않는다.
    private let log = Logger(subsystem: "com.kingjnu.workout", category: "watch")
    private weak var web: WKWebView?
    private var latest: String?
    private var recording = false
    private var interrupted = false
    private var reachable = false
    /// 워치가 배경에 있어 기록을 바꾸지 못하고 기다리는 종류.
    private var called: Measure?
    private var settling: Task<Void, Never>?
    /// 화면이 열리기 전에 온 것 중 마지막. 늘 보내지 못한 전체가 들어 있다.
    private var waiting: String?

    func activate() {
        guard WCSession.isSupported() else { return }
        WCSession.default.delegate = self
        WCSession.default.activate()
        NotificationCenter.default.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { _ in
            MainActor.assumeIsolated { PhoneLink.shared.sendLatest() }
        }
    }

    /// 웹 화면이 다시 열릴 때마다 불린다.
    func connect(_ web: WKWebView?) {
        self.web = web
        report()
        if let waiting { deliver(waiting) }
        waiting = nil
    }

    func send(_ text: String) {
        latest = text
        sendLatest()
    }

    func startWatch(_ measure: Measure) {
        guard WCSession.isSupported(), WCSession.default.isPaired else { return }
        Task {
            // 실패해도 폰만으로 운동할 수 있다. 워치 앱을 직접 열어도 이어진다.
            try? await health.requestAuthorization(toShare: [HKQuantityType.workoutType()], read: [HKQuantityType.workoutType()])
            try? await health.startWatchApp(toHandle: measure.configuration())
        }
    }

    private func sendLatest() {
        guard WCSession.isSupported(), let latest else { return }
        let session = WCSession.default
        guard session.activationState == .activated else { return log.notice("아직 연결을 준비하는 중") }
        let message = ["snapshot": latest]
        // 끊겨 있으면 마지막 것이 나중에 간다.
        do {
            try session.updateApplicationContext(message)
            log.notice("보냄 \(self.state, privacy: .public)")
        } catch {
            // 워치 앱이 생기거나 앱을 다시 볼 때 또 보낸다.
            log.error("보내지 못함 \(self.state, privacy: .public) \(error.localizedDescription, privacy: .public)")
        }
        guard session.isReachable else { return }
        let background = BackgroundTime()
        WCSession.default.sendMessage(message) { @Sendable reply in
            let status = WatchReport(reply)
            Task { @MainActor in
                self.note(status)
                background.end()
            }
        } errorHandler: { @Sendable _ in
            Task { @MainActor in
                self.reachable = false
                self.report()
                self.checkReachable()
                background.end()
            }
        }
    }

    private var state: String {
        let session = WCSession.default
        return "paired=\(session.isPaired) installed=\(session.isWatchAppInstalled) reachable=\(session.isReachable)"
    }

    private func note(_ status: WatchReport) {
        reachable = true
        recording = status.recording
        interrupted = status.interrupted
        report()
        // 워치 앱을 부르면 배경에서도 새 기록을 시작할 수 있다.
        if let waiting = status.waiting, waiting != called { startWatch(waiting) }
        called = status.waiting
    }

    /// 화면을 켜는 순간 잠깐 끊긴 것으로 나올 때가 있어 조금 기다려 다시 본다.
    private func checkReachable() {
        settling?.cancel()
        settling = Task {
            if !WCSession.default.isReachable { try? await Task.sleep(for: .seconds(3)) }
            guard !Task.isCancelled else { return }
            let now = WCSession.default.isReachable
            if now, !reachable { sendLatest() }
            reachable = now
            report()
        }
    }

    private func report() {
        let status = ["reachable": reachable, "recording": recording, "interrupted": interrupted]
        web?.callAsyncJavaScript("window.watchStatus?.(status)", arguments: ["status": status], in: nil, in: .page)
    }

    /// 웹이 파일에 쓰고 답을 보낼 때까지 폰이 앱을 재우지 않게 한다.
    private func receive(_ message: [String: String], _ status: WatchReport?) {
        if let status { note(status) }
        guard let events = message["events"] else { return }
        if web == nil { waiting = events } else { deliver(events) }
    }

    private func deliver(_ events: String) {
        guard let web else { return }
        let background = BackgroundTime()
        web.callAsyncJavaScript("await window.fromWatch?.(text)", arguments: ["text": events], in: nil, in: .page) { _ in
            Task { @MainActor in
                // 바뀐 모습을 워치에 보내는 일이 뒤따른다.
                try? await Task.sleep(for: .seconds(1))
                background.end()
            }
        }
    }
}

struct WatchReport: Sendable {
    let recording: Bool
    let interrupted: Bool
    let waiting: Measure?

    init(_ message: [String: Any]) {
        recording = message["recording"] as? Bool ?? false
        interrupted = message["interrupted"] as? Bool ?? false
        waiting = (message["waiting"] as? String).flatMap(Measure.init)
    }
}

extension PhoneLink: WCSessionDelegate {
    nonisolated func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) {
        guard state == .activated else { return }
        Task { @MainActor in
            self.sendLatest()
            self.checkReachable()
        }
    }
    nonisolated func sessionDidBecomeInactive(_ session: WCSession) {}
    nonisolated func sessionDidDeactivate(_ session: WCSession) { session.activate() }
    nonisolated func sessionWatchStateDidChange(_ session: WCSession) { Task { @MainActor in self.sendLatest() } }
    nonisolated func sessionReachabilityDidChange(_ session: WCSession) { Task { @MainActor in self.checkReachable() } }

    nonisolated func session(_ session: WCSession, didReceiveMessage message: [String: Any]) {
        let (texts, status) = (message.compactMapValues { $0 as? String }, WatchReport(message))
        Task { @MainActor in self.receive(texts, status) }
    }

    /// 끊긴 동안 쌓인 것. 지금 워치가 재고 있는지는 알 수 없다.
    nonisolated func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any]) {
        let texts = userInfo.compactMapValues { $0 as? String }
        Task { @MainActor in self.receive(texts, nil) }
    }
}

/// 폰을 바로 잠가도 하던 일을 마칠 때까지 앱이 멈추지 않게 한다.
@MainActor
private final class BackgroundTime {
    private var id = UIBackgroundTaskIdentifier.invalid

    init() {
        id = UIApplication.shared.beginBackgroundTask { [weak self] in self?.end() }
    }

    func end() {
        guard id != .invalid else { return }
        UIApplication.shared.endBackgroundTask(id)
        id = .invalid
    }
}
