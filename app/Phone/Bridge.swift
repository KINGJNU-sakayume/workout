import UIKit
import WebKit
import WorkoutCore

/// 웹이 부탁한 일을 하고, 끝난 뒤에 답한다. 답하지 못한 저장은 웹이 다시 부탁한다.
@MainActor
final class Bridge: NSObject, WKScriptMessageHandlerWithReply, WKNavigationDelegate {
    private struct BadMessage: Error {}

    private let alarm = RestAlarm()
    private let hub = HubLink()
    private var store: DocumentStore?

    func load(_ view: WKWebView) {
        let page = Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: "dist")!
        view.loadFileURL(page, allowingReadAccessTo: Bundle.main.bundleURL)
    }

    /// 메모리가 모자라 화면이 꺼지면 다시 연다. 저장된 데서 이어진다.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { load(webView) }

    func userContentController(
        _ controller: WKUserContentController, didReceive message: WKScriptMessage,
        replyHandler: @escaping @MainActor @Sendable (Any?, String?) -> Void
    ) {
        do {
            guard let body = message.body as? [String: Any], let type = body["type"] as? String else { throw BadMessage() }
            if type == "savePhoto" {
                let png = try image(body)
                Task {
                    do { replyHandler(try await Sharing.saveToPhotos(png) ? "saved" : "denied", nil) }
                    catch { replyHandler(nil, "\(error)") }
                }
                return
            }
            if type.hasPrefix("hub") {
                Task {
                    do { replyHandler(try await askHub(type, body), nil) }
                    catch { replyHandler(nil, "\(error)") }
                }
                return
            }
            replyHandler(try handle(type, body, from: message.webView), nil)
        } catch {
            replyHandler(nil, "\(error)")
        }
    }

    private func handle(_ type: String, _ body: [String: Any], from view: WKWebView?) throws -> Any? {
        switch type {
        case "readAll":
            return try documents().readAll().mapValues { String(decoding: $0, as: UTF8.self) }
        case "write":
            guard let name = body["name"] as? String, let text = body["text"] as? String else { throw BadMessage() }
            try documents().write(Data(text.utf8), to: name)
        case "remove":
            guard let name = body["name"] as? String else { throw BadMessage() }
            try documents().remove(name)
        case "setAside":
            guard let name = body["name"] as? String else { throw BadMessage() }
            try documents().setAside(name)
        case "askForAlarm":
            alarm.askPermission()
        case "alarm":
            guard let kind = (body["kind"] as? String).flatMap(RestAlarm.Kind.init) else { throw BadMessage() }
            let all = [body] + (body["then"] as? [[String: Any]] ?? [])
            alarm.set(kind, all.compactMap { one in
                (one["endsAt"] as? Double).map { .init(date: Date(timeIntervalSince1970: $0 / 1000), body: one["body"] as? String ?? "") }
            })
        case "renewal":
            return RenewalAlarm.set(on: body["on"] as? Bool ?? true).map { $0.timeIntervalSince1970 * 1000 }
        case "share":
            guard let view else { throw BadMessage() }
            Sharing.share(try image(body), from: view)
        case "watchReady":
            PhoneLink.shared.connect(view)
        case "startWatch":
            PhoneLink.shared.startWatch((body["kind"] as? String).flatMap(Measure.init) ?? .strength)
        case "sendWatch":
            guard let text = body["text"] as? String else { throw BadMessage() }
            PhoneLink.shared.send(text)
        case "openSettings":
            UIApplication.shared.open(URL(string: UIApplication.openSettingsURLString)!)
        default:
            throw BadMessage()
        }
        return nil
    }

    private func askHub(_ type: String, _ body: [String: Any]) async throws -> Any? {
        switch type {
        case "hubOpen": return hub.opened
        case "hubConnect": return try await hub.connect()
        case "hubDisconnect": await hub.disconnect()
        case "hubSent":
            guard let text = body["text"] as? String else { throw BadMessage() }
            hub.remember(sent: text)
        case "hubRequest":
            guard let method = body["method"] as? String, let path = body["path"] as? String else { throw BadMessage() }
            let reply = try await hub.request(method, path, body: body["text"] as? String, version: body["version"] as? Int)
            return ["status": reply.status, "text": reply.text]
        default: throw BadMessage()
        }
        return nil
    }

    private func image(_ body: [String: Any]) throws -> Data {
        guard let text = body["png"] as? String, let png = Data(base64Encoded: text) else { throw BadMessage() }
        return png
    }

    private func documents() throws -> DocumentStore {
        if let store { return store }
        let opened = try DocumentStore(directory: URL.applicationSupportDirectory.appending(path: "workout"))
        store = opened
        return opened
    }
}
