import SwiftUI

@main
struct PhoneApp: App {
    /// 워치가 보낸 것이 화면보다 먼저 올 수 있어 앱이 열릴 때 바로 연결한다.
    @UIApplicationDelegateAdaptor private var delegate: PhoneDelegate

    var body: some Scene {
        WindowGroup {
            WebScreen().ignoresSafeArea().background(Color("Ground").ignoresSafeArea())
        }
    }
}

@MainActor
final class PhoneDelegate: NSObject, UIApplicationDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        PhoneLink.shared.activate()
        return true
    }
}
