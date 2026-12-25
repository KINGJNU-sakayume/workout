import Foundation
import Testing
@testable import WorkoutCore

private struct Case: Decodable { let before: WatchWorkout; let event: WatchEvent; let after: String }

/// 폰의 시험과 같은 모양으로 만든다.
private func brief(_ w: WatchWorkout) -> String {
    let sets = w.exercises.flatMap(\.sets).map { s in "\(s.weight.map(weightText) ?? "-")x\(s.reps)\(s.done ? "+" : "")" }
    let rest = w.rest.map { "\($0.setId) \(Int($0.endsAt)) \($0.total)" } ?? "-"
    let timer = w.timer.map { "\($0.setId) \(Int($0.startedAt)) \(Int($0.endsAt)) \($0.pausedAt.map { "\(Int($0))" } ?? "-")" } ?? "-"
    return (["\(w.current)", rest, timer, "\(w.applied.count)", w.overAt.map { "\(Int($0))" } ?? "-"] + sets).joined(separator: ",")
}

@Test func 폰의_규칙과_워치의_규칙이_같다() throws {
    let file = try #require(Bundle.module.url(forResource: "watch-cases", withExtension: "json"))
    let cases = try JSONDecoder().decode([Case].self, from: Data(contentsOf: file))
    #expect(cases.count == 288)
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

private func cardio(_ id: String, kind: String? = "cardio", reps: Int = 600) -> WatchWorkout {
    WatchWorkout(
        head: .init(id: "w1", planId: nil, kind: kind, routineId: "", routineName: "유산소", date: "2026-12-24", startedAt: "2026-12-24T10:00:00.000Z", gym: ""),
        exercises: [.init(id: id, name: "이름", load: .cardio, step: 0, rest: 0, rule: nil, sets: [.init(id: "s", weight: nil, reps: reps, done: false)])],
        current: 0, rest: nil, applied: []
    )
}

/// 사이클, 근력 두 세트, 걷기.
private func mixed(_ ids: [String] = ["cycle", "a", "incline-walk"]) -> WatchWorkout {
    WatchWorkout(
        head: workout().head,
        exercises: ids.map { id in
            let cardio = id != "a"
            return .init(id: id, name: id, load: cardio ? .cardio : .weight, step: 5, rest: 90, rule: nil,
                         sets: (0..<(cardio ? 1 : 2)).map { .init(id: "\(id)\($0)", weight: cardio ? nil : 40, reps: cardio ? 600 : 12, done: false, incline: 6, speed: 4.5) })
        },
        current: 0, rest: nil, applied: []
    )
}
private let start = now.timeIntervalSince1970 * 1000
private func at(_ seconds: Double) -> Date { now.addingTimeInterval(seconds) }

@Test func 따로_하는_유산소는_끝날_때까지_그_종류로_잰다() {
    #expect(["cycle", "incline-walk", "indoor-walk", "indoor-run"].map { cardio($0).piece(after: nil, now: now)?.measure } == [.cycle, .walk, .walk, .run])
    var w = cardio("indoor-run", kind: "run")
    let piece = w.piece(after: nil, now: now)
    w.exercises[0].sets[0].done = true
    #expect(w.piece(after: piece, now: now)?.measure == .run)
    w.overAt = start
    #expect(w.piece(after: piece, now: now) == nil)
}

@Test func 근력운동_날은_사이클_근력_걷기를_나누어_잰다() {
    var w = mixed()
    let first = w.piece(after: nil, now: now)
    #expect(first?.measure == .cycle && first?.exerciseId == "cycle")
    w.timer = .init(setId: "cycle0", startedAt: start + 3000, endsAt: start + 603_000)
    #expect(w.piece(after: first, now: at(60))?.isSame(as: first) == true)

    w.timer = nil
    w.exercises[0].sets[0].done = true
    let strength = w.piece(after: first, now: at(603))
    #expect(strength?.measure == .strength && strength?.exerciseId == nil)

    // 마지막 세트를 마쳐도 걷기를 시작할 때까지는 근력운동이다. 3초를 세는 동안도 그렇다.
    w.exercises[1].sets[0].done = true
    w.exercises[1].sets[1].done = true
    w.current = 2
    w.timer = .init(setId: "incline-walk0", startedAt: start + 703_000, endsAt: start + 1_303_000)
    #expect(w.piece(after: strength, now: at(701))?.isSame(as: strength) == true)
    let walk = w.piece(after: strength, now: at(703))
    #expect(walk?.measure == .walk && walk?.exerciseId == "incline-walk")

    // 마지막 걷기 뒤에는 새로 재지 않는다.
    w.timer = nil
    w.exercises[2].sets[0].done = true
    #expect(w.piece(after: walk, now: at(1303)) == nil)
}

@Test func 남은_것이_유산소뿐이면_다음_유산소로_이어_잰다() {
    var w = mixed(["cycle", "indoor-run"])
    let cycle = w.piece(after: nil, now: now)
    w.exercises[0].sets[0].done = true
    #expect(w.piece(after: cycle, now: now)?.measure == .run)
}

@Test func 유산소를_미루고_근력부터_하면_근력운동으로_잰다() {
    var w = mixed()
    let waiting = w.piece(after: nil, now: now)
    w.current = 1
    let strength = w.piece(after: waiting, now: now)
    #expect(strength?.measure == .strength)
    #expect(!w.hasWork(waiting!, now: now) && !w.hasWork(strength!, now: now))
    w.exercises[1].sets[0].done = true
    #expect(!w.hasWork(waiting!, now: now) && w.hasWork(strength!, now: now))
    // 사이클 앞뒤의 근력운동은 저마다 한 것이 있을 때만 남긴다.
    w.timer = .init(setId: "cycle0", startedAt: start, endsAt: start + 600_000)
    let cycle = w.piece(after: strength, now: at(1))!
    #expect(cycle.measure == .cycle && w.hasWork(cycle, now: at(60)))
    w.timer = nil
    w.exercises[0].sets[0].done = true
    let second = w.piece(after: cycle, before: w, now: at(600))!
    #expect(second.measure == .strength && !w.hasWork(second, now: at(601)))
    w.exercises[1].sets[1].done = true
    #expect(w.hasWork(second, now: at(700)))
    #expect(!cycle.isSame(as: strength) && second.isSame(as: strength))
}

@Test func 앞선_모습을_모르면_이미_한_세트도_한_것으로_본다() {
    var w = mixed(["a", "incline-walk"])
    w.exercises[0].sets[0].done = true
    #expect(w.hasWork(w.piece(after: nil, now: now)!, now: now))
    #expect(w.hasWork(w.piece(after: nil, before: mixed(["a", "incline-walk"]), now: now)!, now: now))
    #expect(!w.hasWork(w.piece(after: nil, before: w, now: now)!, now: now))
}

@Test func 조각이_바뀐_시각은_시계가_아니라_운동의_시각을_따른다() {
    var before = mixed()
    before.timer = .init(setId: "cycle0", startedAt: start, endsAt: start + 600_000)
    var after = before
    after.timer = nil
    after.exercises[0].sets[0].done = true
    // 늦게 알아도 시간이 다 된 때에 바뀐 것이다.
    #expect(after.turned(from: before, now: at(630)) == at(600))
    #expect(after.turned(from: before, now: at(300)) == at(300))
    #expect(before.turned(from: mixed(), now: at(20)) == now)
    #expect(after.turned(from: nil, now: at(5)) == at(5))
}

@Test func 건강_기록에_이_앱의_기록과_정한_값을_적는다() {
    var w = mixed()
    w.exercises[2].sets[0].done = true
    let walk = WatchWorkout.Piece(workoutId: "w1", measure: .walk, exerciseId: "incline-walk", doneBefore: 0)
    #expect(w.facts(walk, now: now) == .init(texts: ["workoutRecordId": "w1", "workoutExerciseId": "incline-walk"],
                                             numbers: ["workoutInclinePercent": 6, "workoutSpeedKmh": 4.5, "workoutDistanceKm": 0.75]))
    // 도중에 끝내면 한 시간만큼이다.
    w.exercises[2].sets[0].done = false
    w.timer = .init(setId: "incline-walk0", startedAt: start, endsAt: start + 600_000)
    #expect(w.facts(walk, now: at(300)).numbers["workoutDistanceKm"] == 0.375)
    let strength = WatchWorkout.Piece(workoutId: "w1", measure: .strength, exerciseId: nil, doneBefore: 0)
    #expect(w.facts(strength, now: now) == .init(texts: ["workoutRecordId": "w1"], numbers: [:]))
}

@Test func 폰이_먼저_끝내도_하던_유산소는_남기고_시간이_다_된_때까지만_잰다() {
    var w = cardio("incline-walk")
    let piece = w.piece(after: nil, now: now)!
    #expect(!w.hasWork(piece, now: now) && w.overDate(now: now) == nil)
    w.timer = .init(setId: "s", startedAt: start + 3000, endsAt: start + 603_000)
    // 3초를 세는 동안은 아직 한 것이 아니다.
    #expect(!w.hasWork(piece, now: now.addingTimeInterval(1)))
    #expect(w.hasWork(piece, now: now.addingTimeInterval(60)) && w.overDate(now: now.addingTimeInterval(60)) == nil)
    #expect(w.overDate(now: now.addingTimeInterval(603)) == now.addingTimeInterval(603))
    var strength = w
    strength = WatchWorkout(head: cardio("cycle", kind: nil).head, exercises: w.exercises, current: 0, timer: w.timer, applied: [])
    #expect(strength.overDate(now: now.addingTimeInterval(700)) == nil)
}

@Test func 워치에서_유산소를_멈추고_계속한다() throws {
    var box = try WatchBox(directory: folder())
    box.receive(snapshot(1, cardio("incline-walk")))
    try box.startTimer(now: now)
    try box.pauseTimer(now: at(1))
    #expect(box.workout?.timer?.pausedAt == nil)
    try box.pauseTimer(now: at(63))
    let timer = try #require(box.workout?.timer)
    #expect(timer.paused == at(63) && !timer.isOver(at(9000)) && box.workout?.overDate(now: at(9000)) == nil)
    let count = box.outgoing[0].events.count
    try box.extendTimer(by: 60, now: at(64))
    try box.pauseTimer(now: at(65))
    #expect(box.outgoing[0].events.count == count)
    try box.resumeTimer(now: at(163))
    #expect(box.workout?.timer?.start == at(103) && box.workout?.timer?.end == at(703))
    // 멈춘 채로 마치면 멈출 때까지 한 것만 남는다.
    try box.pauseTimer(now: at(283))
    let before = box.workout
    try box.finishTimer(now: at(5000))
    #expect(box.workout?.exercises[0].sets[0].reps == 180 && box.workout?.overAt == nil)
    #expect(box.workout?.turned(from: before, now: at(5000)) == at(283))
}

@Test func 도중에_바꾼_속도는_나누어_더한다() {
    var w = cardio("indoor-run", reps: 1800)
    w.exercises[0].sets[0].speed = 9
    w.exercises[0].sets[0].legs = [.init(seconds: 600, speed: 8)]
    let piece = w.piece(after: nil, now: now)!
    #expect(w.facts(piece, now: now).numbers["workoutDistanceKm"] == 4.333)
}

// 구간 러닝

/// 5분 걷기, 20분 달리기, 5분 걷기.
private func sections() -> WatchWorkout {
    var w = cardio("indoor-run", kind: "run")
    w.exercises[0].sets = [("걷기", 300, 5.0), ("달리기", 1200, 8.0), ("걷기", 300, 5.0)].enumerated().map { i, s in
        .init(id: "s\(i)", weight: nil, reps: s.1, done: false, speed: s.2, name: s.0)
    }
    return w
}

@Test func 구간이_끝나면_세지_않고_다음_구간이_이어진다() throws {
    var box = try WatchBox(directory: folder())
    box.receive(snapshot(1, sections()))
    try box.startTimer(now: at(-3))
    try box.settleTimer(now: at(299))
    #expect(box.workout?.going?.index == 0)
    try box.settleTimer(now: at(300))
    #expect(box.workout?.timer == .init(setId: "s1", startedAt: start + 300_000, endsAt: start + 1_500_000))
    let event = try #require(box.outgoing[0].events.last)
    #expect(event.section == "걷기" && event.speed == 5 && event.reps == 300)
    #expect(box.workout?.overAt == nil)
}

@Test func 오래_멈춰_있던_워치는_지나간_구간을_모두_적는다() throws {
    var box = try WatchBox(directory: folder())
    box.receive(snapshot(1, sections()))
    try box.startTimer(now: at(-3))
    try box.settleTimer(now: at(1600))
    #expect(box.workout?.timer?.setId == "s2" && box.workout?.timer?.end == at(1800))
    try box.settleTimer(now: at(9000))
    #expect(box.workout?.isFinished == true && box.workout?.overAt == start + 1_800_000)
    #expect(box.outgoing[0].events.filter { $0.type == .complete }.map(\.at) == [300, 1500, 1800].map { start + $0 * 1000 })
}

@Test func 워치에서_마치면_러닝_전체를_마친다() throws {
    var box = try WatchBox(directory: folder())
    box.receive(snapshot(1, sections()))
    try box.startTimer(now: at(-3))
    try box.finishTimer(now: at(720))
    #expect(box.workout?.exercises[0].sets.map(\.reps) == [300, 420])
    #expect(box.workout?.isFinished == true && box.workout?.timer == nil && box.workout?.overAt == nil)
}

@Test func 구간_러닝은_마지막_구간까지_한_기록으로_잰다() {
    var w = sections()
    w.timer = .init(setId: "s0", startedAt: start, endsAt: start + 300_000)
    // 다음 구간으로 아직 넘기지 못했어도 러닝은 끝나지 않았다.
    #expect(w.overDate(now: at(310)) == nil)
    #expect(w.piece(after: nil, now: at(310))?.measure == .run)
    #expect(w.overDate(now: at(1801)) == at(1800))
    w.timer?.pausedAt = start + 100_000
    #expect(w.overDate(now: at(9000)) == nil)
}

@Test func 구간_러닝의_거리는_구간마다의_속도로_더한다() {
    var w = sections()
    let piece = w.piece(after: nil, now: now)!
    for i in 0..<3 { w.exercises[0].sets[i].done = true }
    let facts = w.facts(piece, now: now)
    #expect(facts.numbers == ["workoutDistanceKm": 3.5])
    #expect(facts.texts["workoutSections"] == "걷기 5.0km/h 5분, 달리기 8.0km/h 20분, 걷기 5.0km/h 5분")
    // 두 번째 구간을 10분 했다.
    w.exercises[0].sets[1].done = false
    w.exercises[0].sets[2].done = false
    w.timer = .init(setId: "s1", startedAt: start, endsAt: start + 1_200_000)
    #expect(w.facts(piece, now: at(600)).numbers["workoutDistanceKm"] == 1.75)
}

@Test func 끝난_구간의_시각을_안다() {
    var before = sections()
    before.timer = .init(setId: "s0", startedAt: start, endsAt: start + 300_000)
    var after = before
    after.exercises[0].sets[0].done = true
    #expect(before.ended(in: after, now: at(301)).map { [$0.start, $0.end] } == [[now, at(300)]])
    after.exercises[0].sets[1].done = true
    #expect(before.ended(in: after, now: at(1600)).map { [$0.start, $0.end] } == [[now, at(300)], [at(300), at(1500)]])
    #expect(before.ended(in: nil, now: at(120)).map { [$0.start, $0.end] } == [[now, at(120)]])
    #expect(before.ended(in: before, now: at(120)).isEmpty)
    #expect(cardio("cycle").ended(in: nil, now: now).isEmpty)
}

@Test func 다음_구간의_이름과_모두_한_시간을_안다() {
    var w = sections()
    w.timer = .init(setId: "s1", startedAt: start, endsAt: start + 1_200_000)
    w.exercises[0].sets[0].done = true
    #expect(w.going?.title == "달리기" && w.going?.cardioText == "8.0km/h" && w.exercises[0].minutes == 5)
    #expect(cardio("indoor-run").now?.title == "이름")
}

#if canImport(HealthKit)
@Test func 재는_곳은_따로_말하지_않으면_실내다() {
    #expect(Measure.run.configuration().locationType == .indoor)
    #expect(Measure.run.configuration(.outdoor).locationType == .outdoor)
    #expect(Measure.walk.configuration(.outdoor).activityType == .walking)
}
#endif
