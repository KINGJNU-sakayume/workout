import Foundation
import Testing
@testable import WorkoutCore

let t0 = Date(timeIntervalSince1970: 1_800_000_000)
func msg(_ id: String = "a", _ rev: Int = 0, _ sec: Double = 90) -> RestMessage {
    RestMessage(setId: id, revision: rev, endsAt: t0.addingTimeInterval(sec), total: 90, next: "다음 40kg 12회")
}

@Test func remainingRoundsUpAndStopsAtZero() {
    #expect(remainingSeconds(until: t0.addingTimeInterval(71.2), now: t0) == 72)
    #expect(remainingSeconds(until: t0.addingTimeInterval(-3), now: t0) == 0)
}
@Test func dictionaryRoundTrips() {
    #expect(RestMessage(dictionary: msg().dictionary) == msg())
    #expect(RestMessage(dictionary: ["setId": "a"]) == nil)
}
@Test func duplicateIsIgnored() {
    var inbox = RestInbox()
    #expect(inbox.accept(msg(), now: t0) == .show)
    #expect(inbox.accept(msg(), now: t0) == .ignored)
}
@Test func lateArrivalIsIgnored() {
    var inbox = RestInbox()
    #expect(inbox.accept(msg("a", 0, 90), now: t0.addingTimeInterval(95)) == .ignored)
    #expect(inbox.current == nil)
}
@Test func newerRevisionReplacesAndOlderIsIgnored() {
    var inbox = RestInbox()
    _ = inbox.accept(msg("a", 0, 90), now: t0)
    #expect(inbox.accept(msg("a", 1, 100), now: t0) == .show)
    #expect(inbox.accept(msg("a", 0, 90), now: t0) == .ignored)
    #expect(inbox.current?.revision == 1)
}
@Test func skipEndsCurrentRest() {
    var inbox = RestInbox()
    _ = inbox.accept(msg("a", 0, 90), now: t0)
    #expect(inbox.accept(msg("a", 1, 0), now: t0) == .ended)
    #expect(inbox.current == nil)
    #expect(inbox.accept(msg("a", 0, 90), now: t0) == .ignored)
}
@Test func newSetStartsFresh() {
    var inbox = RestInbox()
    _ = inbox.accept(msg("a", 2, 90), now: t0)
    #expect(inbox.accept(msg("b", 0, 90), now: t0) == .show)
}
