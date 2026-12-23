import AuthenticationServices
import UIKit
import WorkoutCore

/// Life Hub에 로그인하고 요청을 보낸다. 토큰은 키체인에만 두고 웹 화면에는 넘기지 않는다.
@MainActor
final class HubLink: NSObject, ASWebAuthenticationPresentationContextProviding {
    struct NotConnected: Error {}
    struct NotAllowed: Error {}

    private static let sentKey = "hub-sent"

    private let server = HubServer(origin: Bundle.main.info("HubOrigin"), site: Bundle.main.info("HubSite"))
    private let network = URLSession(configuration: .ephemeral, delegate: NoRedirect(), delegateQueue: nil)
    private var login: ASWebAuthenticationSession?
    private var refreshing: Task<HubTokens?, Error>?

    var opened: [String: Any] {
        var values: [String: Any] = ["connected": server != nil && HubKeychain.read() != nil]
        values["sent"] = UserDefaults.standard.string(forKey: Self.sentKey)
        return values
    }

    func remember(sent: String) { UserDefaults.standard.set(sent, forKey: Self.sentKey) }

    /// 로그인 창을 닫거나 거절하면 거짓이다.
    func connect() async throws -> Bool {
        guard let server, login == nil else { return false }
        let attempt = HubLogin(server: server)
        guard let callback = await ask(attempt.authorizeURL), let code = attempt.code(from: callback) else { return false }
        let (status, data) = try await send(attempt.exchange(code: code))
        guard status == 200, let tokens = HubTokens(reply: data, keeping: nil, now: Date()) else { return false }
        try HubKeychain.write(tokens)
        return true
    }

    /// 폰에서는 바로 끊는다. Life Hub에 닿지 못해도 토큰은 남지 않는다.
    func disconnect() async {
        let tokens = HubKeychain.read()
        forget()
        if let server, let tokens { _ = try? await send(server.revoke(tokens.refresh)) }
    }

    func request(_ method: String, _ path: String, body: String?, version: Int?) async throws -> (status: Int, text: String) {
        guard let server, var tokens = HubKeychain.read() else { throw NotConnected() }
        if tokens.expires < Date() + 60 {
            guard let fresh = try await refresh(tokens) else { return (401, "{}") }
            tokens = fresh
        }
        guard let first = server.request(method, path, access: tokens.access, body: body, version: version) else { throw NotAllowed() }
        var (status, data) = try await send(first)
        if status == 401 {
            guard let fresh = try await refresh(tokens) else { return (401, "{}") }
            (status, data) = try await send(server.request(method, path, access: fresh.access, body: body, version: version)!)
            if status == 401 { forget() }
        }
        return (status, String(decoding: data, as: UTF8.self))
    }

    /// 갱신 토큰이 바뀌므로 한 번에 하나만 한다. 연결이 끝났으면 nil이고, 닿지 못한 것이면 던진다.
    private func refresh(_ tokens: HubTokens) async throws -> HubTokens? {
        if let refreshing { return try await refreshing.value }
        let task = Task { () throws -> HubTokens? in
            let (status, data) = try await send(server!.refresh(tokens.refresh))
            if status == 400 || status == 401 { forget(); return nil }
            guard status == 200, let fresh = HubTokens(reply: data, keeping: tokens.refresh, now: Date()) else { throw URLError(.badServerResponse) }
            // 기다리는 사이에 연결을 끊었으면 되살리지 않는다.
            guard HubKeychain.read() != nil else { return nil }
            try HubKeychain.write(fresh)
            return fresh
        }
        refreshing = task
        defer { refreshing = nil }
        return try await task.value
    }

    private func forget() {
        HubKeychain.remove()
        UserDefaults.standard.removeObject(forKey: Self.sentKey)
    }

    /// 보내는 사이에 화면이 꺼져도 마칠 시간을 얻는다.
    private func send(_ request: URLRequest) async throws -> (Int, Data) {
        var time = UIBackgroundTaskIdentifier.invalid
        let end = { @MainActor in
            UIApplication.shared.endBackgroundTask(time)
            time = .invalid
        }
        time = UIApplication.shared.beginBackgroundTask { MainActor.assumeIsolated { end() } }
        defer { end() }
        let (data, response) = try await network.data(for: request)
        return ((response as! HTTPURLResponse).statusCode, data)
    }

    private func ask(_ url: URL) async -> URL? {
        defer { login = nil }
        return await withCheckedContinuation { done in
            let session = ASWebAuthenticationSession(url: url, callback: .customScheme("workout")) { callback, _ in done.resume(returning: callback) }
            session.presentationContextProvider = self
            session.prefersEphemeralWebBrowserSession = true
            login = session
            session.start()
        }
    }

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first ?? ASPresentationAnchor()
    }
}

/// 토큰이 다른 주소로 따라가지 않게 한다.
private final class NoRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest) async -> URLRequest? { nil }
}

/// 이 폰의 키체인. 백업이나 다른 기기로 옮겨가지 않는다.
private enum HubKeychain {
    struct Failed: Error { let status: OSStatus }
    private static var item: [CFString: Any] { [kSecClass: kSecClassGenericPassword, kSecAttrService: "life-hub", kSecAttrAccount: "tokens"] }

    static func read() -> HubTokens? {
        var found: CFTypeRef?
        SecItemCopyMatching(item.merging([kSecReturnData: true]) { $1 } as CFDictionary, &found)
        return (found as? Data).flatMap { try? JSONDecoder().decode(HubTokens.self, from: $0) }
    }

    static func write(_ tokens: HubTokens) throws {
        remove()
        let values: [CFString: Any] = [kSecValueData: try JSONEncoder().encode(tokens), kSecAttrAccessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]
        let status = SecItemAdd(item.merging(values) { $1 } as CFDictionary, nil)
        guard status == errSecSuccess else { throw Failed(status: status) }
    }

    static func remove() { SecItemDelete(item as CFDictionary) }
}

private extension Bundle {
    func info(_ key: String) -> String { object(forInfoDictionaryKey: key) as? String ?? "" }
}
