import CryptoKit
import Foundation

/// Life Hub의 주소와, 그곳에 보내는 요청의 모양. 보내는 일은 하지 않는다.
public struct HubServer: Sendable {
    let origin: String
    /// 로그인이 돌아오는 웹 페이지. 끝에 `/`가 있다.
    let site: String

    public init?(origin: String, site: String) {
        guard origin.wholeMatch(of: /https:\/\/[a-z0-9.-]+(:\d+)?/) != nil, site.wholeMatch(of: /https:\/\/[^?#]+\//) != nil else { return nil }
        self.origin = origin
        self.site = site
    }

    var client: String { site + "client.json" }
    var resource: String { origin + "/workout" }

    private static let allowed: Set = ["GET /candidates?status=approved", "PUT /sync", "POST /receipts", "POST /rejections"]

    /// 아는 요청이 아니면 만들지 않는다. `version`은 덮어쓸 문서의 버전이고, 0이면 처음 올리는 것이다.
    public func request(_ method: String, _ path: String, access: String, body: String? = nil, version: Int? = nil) -> URLRequest? {
        guard Self.allowed.contains("\(method) \(path)") else { return nil }
        var request = URLRequest(url: URL(string: resource + "/v1" + path)!)
        request.httpMethod = method
        request.setValue("Bearer \(access)", forHTTPHeaderField: "Authorization")
        if let body {
            request.httpBody = Data(body.utf8)
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        if let version {
            request.setValue(version == 0 ? "*" : "\"\(version)\"", forHTTPHeaderField: version == 0 ? "If-None-Match" : "If-Match")
        }
        return request
    }

    public func refresh(_ token: String) -> URLRequest {
        form(["grant_type": "refresh_token", "refresh_token": token, "client_id": client, "resource": resource])
    }

    /// 이 연결을 통째로 끊는다.
    public func revoke(_ token: String) -> URLRequest {
        form(["token": token, "token_type_hint": "refresh_token", "client_id": client])
    }

    func form(_ values: [String: String]) -> URLRequest {
        var request = URLRequest(url: URL(string: origin + "/oauth/token")!)
        request.httpMethod = "POST"
        request.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        request.httpBody = Data(encode(values).utf8)
        return request
    }
}

/// 로그인 한 번. 중간에서 코드를 가로채도 `verifier`가 없으면 토큰을 받을 수 없다(PKCE).
public struct HubLogin: Sendable {
    let server: HubServer
    let verifier: String
    let state: String

    public init(server: HubServer) {
        self.init(server: server, verifier: randomText(), state: randomText())
    }

    init(server: HubServer, verifier: String, state: String) {
        self.server = server
        self.verifier = verifier
        self.state = state
    }

    public var authorizeURL: URL {
        URL(string: server.origin + "/authorize?" + encode([
            "response_type": "code", "client_id": server.client, "redirect_uri": server.site, "resource": server.resource,
            "scope": "workout:inbox workout:sync", "state": state, "code_challenge_method": "S256",
            "code_challenge": base64url(Data(SHA256.hash(data: Data(verifier.utf8)))),
        ]))!
    }

    /// 내가 시작한 로그인의 답일 때만 코드가 있다.
    public func code(from callback: URL) -> String? {
        guard callback.scheme == "workout", callback.host() == "lifehub" else { return nil }
        let items = URLComponents(url: callback, resolvingAgainstBaseURL: false)?.queryItems ?? []
        let value = { (name: String) in items.first { $0.name == name }?.value }
        guard value("state") == state, [nil, server.origin].contains(value("iss")), let code = value("code"), !code.isEmpty else { return nil }
        return code
    }

    public func exchange(code: String) -> URLRequest {
        server.form(["grant_type": "authorization_code", "code": code, "redirect_uri": server.site, "client_id": server.client,
                     "code_verifier": verifier, "resource": server.resource])
    }
}

public struct HubTokens: Codable, Equatable, Sendable {
    public let access: String
    public let refresh: String
    public let expires: Date

    init(access: String, refresh: String, expires: Date) {
        self.access = access
        self.refresh = refresh
        self.expires = expires
    }

    /// 새 갱신 토큰이 없으면 쓰던 것을 그대로 쓴다.
    public init?(reply: Data, keeping old: String?, now: Date) {
        struct Reply: Decodable { let access_token: String; let refresh_token: String?; let expires_in: Double? }
        guard let reply = try? JSONDecoder().decode(Reply.self, from: reply), let refresh = reply.refresh_token ?? old else { return nil }
        self.init(access: reply.access_token, refresh: refresh, expires: now + (reply.expires_in ?? 3600))
    }
}

private func randomText() -> String {
    base64url(SymmetricKey(size: .bits256).withUnsafeBytes { Data($0) })
}

private func base64url(_ data: Data) -> String {
    data.base64EncodedString().replacing("+", with: "-").replacing("/", with: "_").replacing("=", with: "")
}

/// `+`와 `&`까지 바꿔, 폼과 주소 어디에 넣어도 같은 값으로 읽힌다.
private func encode(_ values: [String: String]) -> String {
    let safe = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~")
    return values.sorted { $0.key < $1.key }.map { "\($0)=\($1.addingPercentEncoding(withAllowedCharacters: safe)!)" }.joined(separator: "&")
}
