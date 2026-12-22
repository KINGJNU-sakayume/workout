import SwiftUI

@main
struct PhoneApp: App {
    // 워치 메시지로 백그라운드에서 깨어날 때도 받을 수 있게 앱과 함께 만든다.
    @State private var link = PhoneLink()
    @State private var showsCardio = false

    var body: some Scene {
        WindowGroup {
            WebScreen(link: link)
                .ignoresSafeArea()
                .overlay { Button("최근 유산소 보기") { showsCardio = true } }
                .sheet(isPresented: $showsCardio) { CardioList() }
        }
    }
}

/// 건강 앱에서 읽은 값을 눈으로 비교하는 시험용 목록.
struct CardioList: View {
    @State private var rows: [CardioRow] = []
    @State private var message = "읽는 중"

    var body: some View {
        List {
            if rows.isEmpty { Text(message) }
            ForEach(rows) { row in
                VStack(alignment: .leading) {
                    Text(row.kind).font(.headline)
                    Text(details(row)).monospacedDigit()
                }
            }
        }
        .task {
            do {
                rows = try await HealthReader().recentCardio(limit: 5)
                message = "가져온 유산소가 없어요. 건강 앱 권한을 확인해 주세요."
            } catch {
                message = error.localizedDescription
            }
        }
    }

    private func details(_ row: CardioRow) -> String {
        var parts = ["\(row.minutes)분"]
        if let kilometers = row.kilometers { parts.append(kilometers.formatted(.number.precision(.fractionLength(2))) + "km") }
        if let heartRate = row.averageHeartRate { parts.append("평균 \(heartRate)회/분") }
        return parts.joined(separator: ", ")
    }
}
