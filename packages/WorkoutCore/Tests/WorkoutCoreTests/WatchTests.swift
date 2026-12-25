import Foundation
import Testing
@testable import WorkoutCore

private struct Case: Decodable { let before: WatchWorkout; let event: WatchEvent; let after: String }

/// 폰의 시험과 같은 모양으로 만든다.
private func brief(_ w: WatchWorkout) -> String {
    let sets = w.exercises.flatMap(\.sets).map { s in "\(s.weight.map(weightText) ?? "-")x\(s.reps)\(s.done ? "+" : "")" }
    let rest = w.rest.map { "\($0.setId) \(Int($0.endsAt)) \($0.total)" } ?? "-"
    let timer = w.timer.map { "\($0.setId) \(Int($0.startedAt)) \(Int($0.endsAt))" } ?? "-"
    return (["\(w.current)", rest, timer, "\(w.applied.count)"] + sets).joined(separator: ",")
}

@Test func 폰의_규칙과_워치의_규칙이_같다() throws {
    let file = try #require(Bundle.module.url(forResource: "watch-cases", withExtension: "json"))
    let cases = try JSONDecoder().decode([Case].self, from: Data(contentsOf: file))
    #expect(cases.count == 241)
    for (i, c) in cases.enumerated() { #expect(brief(c.before.applying(c.event)) == c.after, "\(i)번째") }
}

private let now = Date(timeIntervalSince1970: 1_800_000_000)
private func workout(_ id: String = "w1", weight: Double? = 40, sets: Int = 2) -> WatchWorkout {
    WatchWorkout(
        head: .init(id: id, planId: nil, routineId: "r", routineName: "이름", date: "2026-12-24", startedAt: "2026-12-24T10:00:00.000Z", gym: ""),
        exercises: ["a", "b"].map { e in
            .init(id: e, name: "운동 \(e)", load: .weight, step: 5, rest: 90, rule: nil,
                  sets: (0..<sets).map { .init(id: "\(id)\(e)\($0)", weight: weight, reps: 12, done: false) })
        },
        current: 0, rest: nil, applied: []
    )
}
private func snapshot(_ seq: Double, _ workout: WatchWorkout?, acked: [String] = []) -> WatchSnapshot {
    WatchSnapshot(seq: seq, workout: workout, idle: .init(date: "2026-12-24", title: "오늘은 이름", note: "폰에서 시작하세요"), acked: acked)
}
private func folder() -> URL { FileManager.default.temporaryDirectory.appending(path: UUID().uuidString) }

@Test func 워치에서_한_체크는_꺼져도_남고_폰이_저장했다고_할_때까지_보낸다() throws {
    let directory = folder()
    var box = try WatchBox(directory: directory)
    box.receive(snapshot(1, workout()))
    try box.complete(now: now)
    #expect(box.workout?.exercises[0].sets[0].done == true)

    var again = try WatchBox(directory: directory)
    #expect(again.workout?.exercises[0].sets[0].done == true)
    let batch = try #require(again.outgoing.first)
    #expect(batch.workout.id == "w1" && batch.events.count == 1)

    // 폰이 넣었지만 아직 저장하지 못했다.
    var applied = workout().applying(batch.events[0])
    applied.exercises[0].sets[1].reps = 7
    again.receive(snapshot(2, applied))
    #expect(again.outgoing.count == 1)
    #expect(again.workout?.exercises[0].sets.map(\.reps) == [12, 7])
    again.receive(snapshot(3, applied, acked: [batch.events[0].id]))
    #expect(again.outgoing.isEmpty)
    #expect(try WatchBox(directory: directory).outgoing.isEmpty)
}

@Test func 폰에서_취소한_체크는_워치에_다시_나타나지_않는다() throws {
    var box = try WatchBox(directory: folder())
    box.receive(snapshot(1, workout()))
    try box.complete(now: now)
    var undone = workout()
    undone.applied = box.outgoing[0].events.map(\.id)
    box.receive(snapshot(2, undone))
    #expect(box.workout?.exercises[0].sets[0].done == false)
}

@Test func 늦게_온_옛_모습은_받지_않는다() throws {
    var box = try WatchBox(directory: folder())
    let new = box.receive(snapshot(5, workout()))
    let old = box.receive(snapshot(4, nil))
    #expect(new && !old)
    #expect(box.workout != nil)
}

@Test func 끝낸_운동은_폰이_답하기_전에도_다시_보이지_않지만_체크는_보낸다() throws {
    var box = try WatchBox(directory: folder())
    box.receive(snapshot(1, workout(sets: 1)))
    try box.complete(now: now)
    try box.complete(now: now)
    #expect(box.workout?.isFinished == true)
    try box.end(now: now)
    #expect(box.workout == nil)
    #expect(box.outgoing[0].events.map(\.type) == [.complete, .complete, .end])
    // 폰이 다음 운동을 시작해도 앞 운동의 체크를 함께 보낸다.
    box.receive(snapshot(2, workout("w2")))
    try box.complete(now: now)
    #expect(box.workout?.head.id == "w2")
    #expect(box.outgoing.map(\.workout.id) == ["w1", "w2"])
}

@Test func 무게를_정하지_않은_세트는_마칠_수_없다() throws {
    var box = try WatchBox(directory: folder())
    box.receive(snapshot(1, workout(weight: nil)))
    try box.complete(now: now)
    #expect(box.outgoing.isEmpty)
    try box.setNumbers(weight: 20, reps: 12, now: now)
    #expect(box.workout?.exercises[0].sets.allSatisfy { $0.weight == 20 } == true)
    try box.complete(now: now)
    #expect(box.workout?.exercises[0].sets[0].done == true)
}

@Test func 휴식을_늘리고_건너뛴다() throws {
    var box = try WatchBox(directory: folder())
    box.receive(snapshot(1, workout()))
    try box.complete(now: now)
    let end = try #require(box.workout?.rest?.end)
    try box.extendRest(by: 10, now: now)
    #expect(box.workout?.rest?.end == end.addingTimeInterval(10))
    try box.skipRest(now: now)
    #expect(box.workout?.rest == nil)
}

@Test func 폰의_운동에_다시_연_마친_운동이_있으면_할_것부터_보여준다() {
    var w = workout()
    for i in 0..<2 { w.exercises[0].sets[i].done = true }
    #expect(w.now?.exercise.id == "b")
}

@Test func 다음에_할_것을_폰과_같은_글로_쓴다() throws {
    var box = try WatchBox(directory: folder())
    box.receive(snapshot(1, workout()))
    try box.complete(now: now)
    #expect(box.workout?.nextText == "다음 40kg 12회")
    var left = try #require(box.workout)
    left.exercises[1].sets[0].done = true
    left.current = 1
    #expect(left.nextText == "다음 운동 b, 2세트부터")
}

@Test func 모양이_다른_파일이_있어도_열린다() throws {
    let directory = folder()
    try DocumentStore(directory: directory).write(Data(#"{"seq":"?"}"#.utf8), to: "watch")
    #expect(try WatchBox(directory: directory).workout == nil)
    #expect(try FileManager.default.contentsOfDirectory(atPath: directory.path).contains("watch.broken"))
}

// 유산소

private func cardio(incline: Double? = 10, reps: Int = 1200) -> WatchWorkout {
    WatchWorkout(
        head: .init(id: "w1", planId: nil, routineId: "r", routineName: "이름", date: "2026-12-24", startedAt: "2026-12-24T10:00:00.000Z", gym: ""),
        exercises: [
            .init(id: "walk", name: "걷기", load: .cardio, step: 0, rest: 0, rule: nil, fields: ["incline", "speed"],
                  sets: [.init(id: "s1", weight: nil, reps: reps, done: false, incline: incline, speed: 5)]),
            .init(id: "cycle", name: "사이클", load: .cardio, step: 0, rest: 0, rule: nil, fields: ["distance"],
                  sets: [.init(id: "s2", weight: nil, reps: 300, done: false)]),
        ],
        current: 0, rest: nil, applied: []
    )
}

@Test func 유산소를_시작하고_늘리고_시간이_지난_뒤_마치면_계획한_시간만큼_적는다() throws {
    var box = try WatchBox(directory: folder())
    box.receive(snapshot(1, cardio()))
    #expect(box.workout?.now?.cardioText == "10%, 5.0km/h")
    try box.startTimer(now: now)
    #expect(box.workout?.timer?.end == now.addingTimeInterval(1203))
    try box.extendTimer(by: 60, now: now.addingTimeInterval(30))
    #expect(box.workout?.timer?.end == now.addingTimeInterval(1263))
    try box.finishTimer(now: now.addingTimeInterval(5000))
    let event = try #require(box.outgoing[0].events.last)
    #expect(event.type == .complete && event.reps == 1260 && event.incline == 10 && event.speed == 5)
    #expect(event.at == now.addingTimeInterval(1263).timeIntervalSince1970 * 1000)
    #expect(box.workout?.timer == nil && box.workout?.rest == nil && box.workout?.now?.exercise.id == "cycle")
}

@Test func 유산소를_일찍_끝내면_한_시간만큼_적고_나서_운동을_끝낸다() throws {
    var box = try WatchBox(directory: folder())
    box.receive(snapshot(1, cardio()))
    try box.startTimer(now: now)
    try box.end(now: now.addingTimeInterval(723))
    #expect(box.outgoing[0].events.map(\.type) == [.timer, .complete, .end])
    #expect(box.outgoing[0].events[1].reps == 720)
}

@Test func 경사나_속도가_비어_있으면_워치에서_시작할_수_없다() throws {
    var box = try WatchBox(directory: folder())
    box.receive(snapshot(1, cardio(incline: nil)))
    #expect(box.workout?.now?.needsPhone == true)
    try box.startTimer(now: now)
    try box.complete(now: now)
    #expect(box.outgoing.isEmpty)
}

@Test func 하던_유산소는_워치_앱이_꺼져도_이어진다() throws {
    let directory = folder()
    var box = try WatchBox(directory: directory)
    box.receive(snapshot(1, cardio()))
    try box.startTimer(now: now)
    #expect(try WatchBox(directory: directory).workout?.timer?.setId == "s1")
}

// 버티는 운동

@Test func 버티는_운동은_바로_시작하고_버틴_만큼_적은_뒤_쉰다() throws {
    var plank = workout()
    plank.exercises[0] = .init(id: "hold", name: "버티기", load: .time, step: 0, rest: 60, rule: nil,
                               sets: (0..<2).map { .init(id: "h\($0)", weight: nil, reps: 30, done: false) })
    var box = try WatchBox(directory: folder())
    box.receive(snapshot(1, plank))
    try box.startTimer(now: now)
    #expect(box.workout?.timer?.start == now && box.workout?.timer?.end == now.addingTimeInterval(30))
    try box.cancelTimer(now: now.addingTimeInterval(1))
    try box.finishTimer(now: now.addingTimeInterval(22))
    #expect(box.workout?.exercises[0].sets.map(\.reps) == [22, 30])
    #expect(box.workout?.timer == nil && box.workout?.rest?.end == now.addingTimeInterval(82))
}

@Test func 유산소는_3초를_세고_그동안_취소하거나_바로_시작한다() throws {
    var box = try WatchBox(directory: folder())
    box.receive(snapshot(1, cardio()))
    try box.startTimer(now: now)
    #expect(box.workout?.timer?.start == now.addingTimeInterval(3))
    try box.finishTimer(now: now.addingTimeInterval(1))
    #expect(box.workout?.exercises[0].sets[0].done == false)
    try box.cancelTimer(now: now.addingTimeInterval(1))
    #expect(box.workout?.timer == nil && box.workout?.now?.set.reps == 1200)

    try box.startTimer(now: now)
    try box.beginTimer(now: now.addingTimeInterval(1))
    #expect(box.workout?.timer?.start == now.addingTimeInterval(1) && box.workout?.timer?.end == now.addingTimeInterval(1201))
    let count = box.outgoing[0].events.count
    try box.beginTimer(now: now.addingTimeInterval(2))
    #expect(box.outgoing[0].events.count == count)
}
