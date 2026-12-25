import HealthKit
import SwiftUI

@main
struct WatchApp: App {
    @WKApplicationDelegateAdaptor private var delegate: WatchDelegate

    var body: some Scene {
        WindowGroup { RootScreen(model: delegate.model) }
    }
}

@MainActor
final class WatchDelegate: NSObject, WKApplicationDelegate {
    let model = WatchModel()

    func applicationDidBecomeActive() { model.becameActive() }
    func handle(_ workoutConfiguration: HKWorkoutConfiguration) { model.startedByPhone(workoutConfiguration.activityType) }
    func handleActiveWorkoutRecovery() { model.recover() }
}
