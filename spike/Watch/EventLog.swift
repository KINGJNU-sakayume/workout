import Foundation
import WatchKit

/// 진동이 오지 않는 원인을 찾으려고 워치에서 생긴 일의 시각만 남긴다. 심박수 같은 건강 정보는 적지 않는다.
@MainActor
enum EventLog {
    private static let file = URL.documentsDirectory.appending(path: "events.log")

    static func write(_ text: String) {
        let state = switch WKApplication.shared().applicationState {
        case .active: "active"
        case .inactive: "inactive"
        case .background: "background"
        @unknown default: "unknown"
        }
        let line = Data(String(format: "%.2f [%@] %@\n", Date().timeIntervalSince1970, state, text).utf8)
        if let handle = try? FileHandle(forWritingTo: file) {
            defer { try? handle.close() }
            _ = try? handle.seekToEnd()
            try? handle.write(contentsOf: line)
        } else {
            try? line.write(to: file)
        }
    }
}
