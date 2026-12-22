import SwiftUI

@main
struct PhoneApp: App {
    // 워치 메시지로 백그라운드에서 깨어날 때도 받을 수 있게 앱과 함께 만든다.
    @State private var link = PhoneLink()

    var body: some Scene {
        WindowGroup {
            WebScreen(link: link).ignoresSafeArea()
        }
    }
}
