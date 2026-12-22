import Foundation
import HealthKit
import UIKit
import WatchConnectivity
import WorkoutCore

/// 웹 화면과 워치 사이를 잇는다.
@MainActor
final class PhoneLink: NSObject {
    private let store = HKHealthStore()
    private var sendToWeb: (([String: Any]) -> Void)?
    private var waitingForWeb: [[String: Any]] = []
    /// 연결 준비가 끝나기 전에 보내면 시스템이 버리므로 모아 둔다.
    private var waitingForActivation: [[String: Any]] = []

    override init() {
        super.init()
        WCSession.default.delegate = self
        WCSession.default.activate()
    }

    func connect(_ send: @escaping ([String: Any]) -> Void) {
        sendToWeb = send
        waitingForWeb.forEach(send)
        waitingForWeb = []
    }

    func handleWeb(_ body: [String: Any]) {
        switch body["type"] as? String {
        case "start":
            Task { await startWatch() }
        case "rest":
            guard let rest = RestMessage(dictionary: body) else { return emit(["type": "failed", "reason": "잘못된 휴식 메시지"]) }
            send(rest.dictionary.merging(["type": "rest"]) { $1 })
        case "end":
            send(["type": "end"])
        default:
            break
        }
    }

    private func startWatch() async {
        let configuration = HKWorkoutConfiguration()
        configuration.activityType = .traditionalStrengthTraining
        configuration.locationType = .indoor
        do {
            try await store.requestAuthorization(toShare: [HKQuantityType.workoutType()], read: [HKQuantityType.workoutType()])
            try await store.startWatchApp(toHandle: configuration)
            emit(["type": "delivered"])
        } catch {
            emit(["type": "failed", "reason": error.localizedDescription])
        }
    }

    private func send(_ message: [String: Any]) {
        guard WCSession.default.activationState == .activated else {
            waitingForActivation.append(message)
            return emit(["type": "queued"])
        }
        guard WCSession.default.isReachable else { return queue(message) }
        // 응답이 늦어 두 번 보내게 되어도 워치의 RestInbox가 같은 번호를 거른다.
        nonisolated(unsafe) let copy = message
        let isRest = message["type"] as? String == "rest"
        let background = BackgroundTime()
        WCSession.default.sendMessage(message) { @Sendable reply in
            let recording = reply["recording"] as? Bool ?? false
            Task { @MainActor in
                // 운동 기록이 꺼져 있으면 손목을 내렸을 때 진동하지 않을 수 있다.
                self.emit(isRest && !recording
                    ? ["type": "failed", "reason": "워치 운동이 꺼져 있어요. 운동 시작을 눌러 주세요."]
                    : ["type": "delivered"])
                background.end()
            }
        } errorHandler: { @Sendable _ in
            Task { @MainActor in
                self.queue(copy)
                background.end()
            }
        }
    }

    private func sendWaiting() {
        let messages = waitingForActivation
        waitingForActivation = []
        messages.forEach(send)
    }

    private func queue(_ message: [String: Any]) {
        WCSession.default.transferUserInfo(message)
        emit(["type": "queued"])
    }

    private func emit(_ event: [String: Any]) {
        guard let sendToWeb else { return waitingForWeb.append(event) }
        sendToWeb(event)
    }

    private nonisolated func receive(_ message: [String: Any]) {
        switch message["type"] as? String {
        case "rest":
            guard let rest = RestMessage(dictionary: message) else { return }
            Task { @MainActor in self.emit(rest.dictionary.merging(["type": "rest"]) { $1 }) }
        case "watchInterrupted":
            Task { @MainActor in self.emit(["type": "watchInterrupted"]) }
        default:
            break
        }
    }
}

extension PhoneLink: WCSessionDelegate {
    nonisolated func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) {
        guard state == .activated else { return }
        Task { @MainActor in self.sendWaiting() }
    }
    nonisolated func sessionDidBecomeInactive(_ session: WCSession) {}
    nonisolated func sessionDidDeactivate(_ session: WCSession) { session.activate() }

    nonisolated func session(
        _ session: WCSession, didReceiveMessage message: [String: Any], replyHandler: @escaping ([String: Any]) -> Void
    ) {
        receive(message)
        replyHandler([:])
    }

    nonisolated func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any]) {
        receive(userInfo)
    }
}

/// 폰을 바로 잠가도 전송 실패를 처리해 다시 보낼 때까지 앱이 멈추지 않게 한다.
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
