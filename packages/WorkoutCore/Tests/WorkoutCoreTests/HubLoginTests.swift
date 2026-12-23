import Foundation
import Testing
@testable import WorkoutCore

private let server = HubServer(origin: "https://hub.example", site: "https://apps.example/workout/lifehub/")!
private func query(_ data: Data) -> [String: String] {
    var parts = URLComponents()
    parts.percentEncodedQuery = String(decoding: data, as: UTF8.self)
    return Dictionary(uniqueKeysWithValues: (parts.queryItems ?? []).map { ($0.name, $0.value ?? "") })
}

@Test func 확인값은_표준_예시와_같다() {
    // RFC 7636 부록 B
    let login = HubLogin(server: server, verifier: "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk", state: "s")
    let items = URLComponents(url: login.authorizeURL, resolvingAgainstBaseURL: false)!.queryItems!
    let value = { (name: String) in items.first { $0.name == name }?.value }
    #expect(value("code_challenge") == "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM")
    #expect(value("code_challenge_method") == "S256")
    #expect(value("redirect_uri") == "https://apps.example/workout/lifehub/")
    #expect(value("client_id") == "https://apps.example/workout/lifehub/client.json")
    #expect(value("resource") == "https://hub.example/workout")
    #expect(value("scope") == "workout:inbox workout:sync")
    #expect(login.authorizeURL.absoluteString.hasPrefix("https://hub.example/authorize?"))
    #expect(!login.authorizeURL.absoluteString.contains("dBjftJeZ4CVP"))
}

@Test func 로그인마다_다른_값을_쓴다() {
    let one = HubLogin(server: server), two = HubLogin(server: server)
    #expect(one.verifier != two.verifier && one.state != two.state)
    #expect(one.verifier.count == 43)
}

@Test func 내가_시작한_로그인의_답만_받는다() {
    let login = HubLogin(server: server, verifier: "v", state: "right")
    #expect(login.code(from: URL(string: "workout://lifehub?code=abc&state=right&iss=https%3A%2F%2Fhub.example")!) == "abc")
    #expect(login.code(from: URL(string: "workout://lifehub?code=abc&state=right")!) == "abc")
    for wrong in ["code=abc&state=wrong", "code=abc", "error=access_denied&state=right", "code=&state=right", "code=abc&state=right&iss=https%3A%2F%2Fevil.example"] {
        #expect(login.code(from: URL(string: "workout://lifehub?\(wrong)")!) == nil)
    }
    #expect(login.code(from: URL(string: "workout://other?code=abc&state=right")!) == nil)
}

@Test func 토큰을_받고_갱신하고_끊는_요청() {
    let login = HubLogin(server: server, verifier: "v+/", state: "s")
    let first = login.exchange(code: "a+b&c")
    #expect(first.url == URL(string: "https://hub.example/oauth/token"))
    #expect(first.httpMethod == "POST")
    #expect(query(first.httpBody!)["code"] == "a+b&c")
    #expect(String(decoding: first.httpBody!, as: UTF8.self).contains("a%2Bb%26c"))
    #expect(query(first.httpBody!)["code_verifier"] == "v+/")
    let next = query(server.refresh("r").httpBody!)
    #expect(next["grant_type"] == "refresh_token" && next["refresh_token"] == "r" && next["resource"] == "https://hub.example/workout")
    let end = query(server.revoke("r").httpBody!)
    #expect(end["token"] == "r" && end["grant_type"] == nil)
}

@Test func 토큰의_답을_읽는다() {
    let now = Date(timeIntervalSince1970: 1000)
    let body = Data(#"{"access_token":"a","refresh_token":"r","expires_in":3600,"token_type":"bearer"}"#.utf8)
    let tokens = HubTokens(reply: body, keeping: nil, now: now)
    #expect(tokens == HubTokens(access: "a", refresh: "r", expires: Date(timeIntervalSince1970: 4600)))
    let same = HubTokens(reply: Data(#"{"access_token":"b"}"#.utf8), keeping: "old", now: now)
    #expect(same?.refresh == "old")
    #expect(HubTokens(reply: Data(#"{"access_token":"b"}"#.utf8), keeping: nil, now: now) == nil)
    #expect(HubTokens(reply: Data("<html>".utf8), keeping: "old", now: now) == nil)
}

@Test func 운동_주소로만_보낸다() {
    #expect(server.request("GET", "/candidates?status=approved", access: "t")?.url == URL(string: "https://hub.example/workout/v1/candidates?status=approved"))
    let put = server.request("PUT", "/sync", access: "t", body: "{}", version: 3)
    #expect(put?.value(forHTTPHeaderField: "If-Match") == "\"3\"")
    #expect(put?.value(forHTTPHeaderField: "Authorization") == "Bearer t")
    #expect(server.request("PUT", "/sync", access: "t", body: "{}", version: 0)?.value(forHTTPHeaderField: "If-None-Match") == "*")
    for (method, path) in [("GET", "/../../food/v1/candidates"), ("GET", "@evil.example/"), ("DELETE", "/sync"), ("GET", "/sync"), ("POST", "/sync"), ("GET", "")] {
        #expect(server.request(method, path, access: "t") == nil)
    }
}

@Test func 주소가_https가_아니면_쓰지_않는다() {
    #expect(HubServer(origin: "http://hub.example", site: "https://apps.example/") == nil)
    #expect(HubServer(origin: "https://hub.example/", site: "https://apps.example/") == nil)
    #expect(HubServer(origin: "", site: "") == nil)
}
