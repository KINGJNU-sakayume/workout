import Foundation
import HealthKit
import WatchConnectivity
import WatchKit
import WorkoutCore

/// 폰이 보낸 것을 WorkoutSession에 넘기고, 워치에서 생긴 일을 폰에 알린다.
@MainActor
final class WatchLink: NSObject {
    private let workout: WorkoutSession
    /// 연결 준비가 끝나기 전에 보내면 시스템이 버리므로 모아 둔다.
    private var waitingForActivation: [[String: Any]] = []

    init(workout: WorkoutSession) {
        self.workout = workout
        super.init()
        workout.onInterrupted = { [weak self] in self?.send(["type": "watchInterrupted"]) }
        workout.onLocalChange = { [weak self] rest in self?.send(rest.dictionary.merging(["type": "rest"]) { $1 }) }
        WCSession.default.delegate = self
        WCSession.default.activate()
    }

    private func send(_ message: [String: Any]) {
        guard WCSession.default.activationState == .activated else { return waitingForActivation.append(message) }
        guard WCSession.default.isReachable else {
            WCSession.default.transferUserInfo(message)
            return
        }
        nonisolated(unsafe) let copy = message
        WCSession.default.sendMessage(message, replyHandler: { @Sendable _ in }) { @Sendable _ in
            WCSession.default.transferUserInfo(copy)
        }
    }

    private func sendWaiting() {
        let messages = waitingForActivation
        waitingForActivation = []
        messages.forEach(send)
    }

    private nonisolated func receive(_ message: [String: Any]) {
        switch message["type"] as? String {
        case "rest":
            guard let rest = RestMessage(dictionary: message) else { return }
            Task { @MainActor in self.workout.receive(rest) }
        case "end":
            Task { @MainActor in try? await self.workout.end() }
        default:
            break
        }
    }
}

extension WatchLink: WCSessionDelegate {
    nonisolated func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) {
        guard state == .activated else { return }
        Task { @MainActor in self.sendWaiting() }
    }

    nonisolated func session(
        _ session: WCSession, didReceiveMessage message: [String: Any], replyHandler: @escaping ([String: Any]) -> Void
    ) {
        receive(message)
        nonisolated(unsafe) let reply = replyHandler
        Task { @MainActor in reply(["recording": self.workout.isRecording]) }
    }

    nonisolated func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any]) {
        receive(userInfo)
    }
}

/// 폰의 `startWatchApp`이 워치 앱을 깨우면 운동을 시작한다.
@MainActor
final class WatchDelegate: NSObject, WKApplicationDelegate {
    let workout = WorkoutSession()
    private var link: WatchLink?

    func applicationDidFinishLaunching() {
        link = WatchLink(workout: workout)
        EventLog.write("launch")
    }

    func applicationDidBecomeActive() { EventLog.write("didBecomeActive") }
    func applicationWillResignActive() { EventLog.write("willResignActive") }
    func applicationDidEnterBackground() { EventLog.write("didEnterBackground") }
    func applicationWillEnterForeground() { EventLog.write("willEnterForeground") }

    func handle(_ workoutConfiguration: HKWorkoutConfiguration) {
        EventLog.write("handle start")
        Task {
            do { try await workout.start() } catch { EventLog.write("start failed code=\((error as NSError).code)") }
        }
    }
}
