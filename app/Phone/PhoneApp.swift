import SwiftUI

@main
struct PhoneApp: App {
    var body: some Scene {
        WindowGroup {
            WebScreen().ignoresSafeArea().background(Color("Ground").ignoresSafeArea())
        }
    }
}
