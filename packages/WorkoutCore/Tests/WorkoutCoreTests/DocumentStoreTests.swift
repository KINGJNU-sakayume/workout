import Foundation
import Testing
@testable import WorkoutCore

private func temporaryDirectory() -> URL {
    FileManager.default.temporaryDirectory.appending(path: "store-\(UUID().uuidString)")
}
private let old = Data(#"{"set":1}"#.utf8)
private let new = Data(#"{"set":2}"#.utf8)

@Test func writtenDocumentIsReadByANewStore() throws {
    let directory = temporaryDirectory()
    let store = try DocumentStore(directory: directory)
    try store.write(old, to: "active")
    try store.write(new, to: "active")
    try store.write(old, to: "records/a-1")
    #expect(try DocumentStore(directory: directory).readAll() == ["active": new, "records/a-1": old])
}
@Test func failedWriteKeepsTheOldDocument() throws {
    let directory = temporaryDirectory()
    let store = try DocumentStore(directory: directory)
    try store.write(old, to: "active")
    try FileManager.default.setAttributes([.posixPermissions: 0o500], ofItemAtPath: directory.path)
    #expect(throws: (any Error).self) { try store.write(new, to: "active") }
    try FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: directory.path)
    #expect(try store.readAll() == ["active": old])
}
@Test func brokenDocumentIsSetAside() throws {
    let directory = temporaryDirectory()
    let store = try DocumentStore(directory: directory)
    let broken = Data(#"{"set":"#.utf8)
    try store.write(old, to: "state")
    try broken.write(to: directory.appending(path: "active.json"))
    #expect(try store.readAll() == ["state": old])
    // 새로 저장해도 깨진 원본은 남는다.
    try store.write(new, to: "active")
    #expect(try Data(contentsOf: directory.appending(path: "active.broken")) == broken)
    // 또 깨져도 먼저 남긴 것을 덮지 않는다.
    try old.dropLast().write(to: directory.appending(path: "active.json"))
    _ = try store.readAll()
    #expect(try Data(contentsOf: directory.appending(path: "active.broken")) == broken)
}
@Test func removedDocumentIsGoneAndRemovingTwiceIsFine() throws {
    let store = try DocumentStore(directory: temporaryDirectory())
    try store.write(old, to: "active")
    try store.remove("active")
    try store.remove("active")
    #expect(try store.readAll().isEmpty)
}
@Test(arguments: ["../x", "/x", "a//b", "a/", "", "A b"]) func escapingNameIsRejected(name: String) throws {
    let store = try DocumentStore(directory: temporaryDirectory())
    #expect(throws: DocumentStore.InvalidName.self) { try store.write(old, to: name) }
}
@Test func documentCanBeSetAsideByName() throws {
    let directory = temporaryDirectory()
    let store = try DocumentStore(directory: directory)
    try store.write(old, to: "records/a")
    try store.setAside("records/a")
    try store.setAside("records/none")
    #expect(try store.readAll().isEmpty)
    #expect(try Data(contentsOf: directory.appending(path: "records/a.broken")) == old)
}
