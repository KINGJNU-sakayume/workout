import SwiftUI
import WorkoutCore

@main
struct WatchApp: App {
    @WKApplicationDelegateAdaptor private var delegate: WatchDelegate

    var body: some Scene {
        WindowGroup {
            RootView(workout: delegate.workout)
        }
    }
}

struct RootView: View {
    let workout: WorkoutSession
    @State private var problem: String?

    var body: some View {
        Group {
            switch workout.phase {
            case .idle:
                ScrollView { testButtons(title: "준비됨", showsStart: true) }
            case .interrupted:
                ScrollView { testButtons(title: "다른 운동이 시작돼 기록이 끝났어요", showsStart: true) }
            case .lifting:
                GeometryReader { geometry in
                    ScrollView {
                        LiftingScreen().frame(height: geometry.size.height)
                        testButtons(title: "시험용", showsStart: false)
                    }
                }
                .ignoresSafeArea()
            case .resting(let rest):
                RestScreen(rest: rest, extend: { workout.extendRest(by: 10) }, skip: workout.skipRest)
            case .restOver:
                RestOverScreen(dismiss: workout.dismissRestOver)
            }
        }
        #if DEBUG
        .onAppear(perform: showRequestedScreen)
        #endif
    }

    private func testButtons(title: String, showsStart: Bool) -> some View {
        VStack(spacing: 8) {
            Text(title)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
            if let problem { Text(problem).font(.footnote).foregroundStyle(.secondary) }
            if showsStart {
                Button("시작") { run { try await workout.start() } }
            }
            Button("10초 쉬기") {
                workout.receive(RestMessage(
                    setId: UUID().uuidString, revision: 0, endsAt: Date().addingTimeInterval(10), total: 10, next: "다음 40kg 12회"
                ))
            }
            if !showsStart {
                Button("운동 종료") { run { try await workout.end() } }
            }
        }
        .padding()
    }

    private func run(_ work: @escaping () async throws -> Void) {
        problem = nil
        Task {
            do { try await work() } catch { problem = error.localizedDescription }
        }
    }

    #if DEBUG
    private func showRequestedScreen() {
        let rest = RestMessage(setId: "preview", revision: 0, endsAt: Date().addingTimeInterval(74), total: 90, next: "다음 40kg 12회")
        switch ProcessInfo.processInfo.environment["SPIKE_SCREEN"] {
        case "lifting": workout.preview(.lifting)
        case "resting": workout.preview(.resting(rest))
        case "restOver": workout.preview(.restOver(rest))
        case "interrupted": workout.preview(.interrupted)
        default: break
        }
    }
    #endif
}
