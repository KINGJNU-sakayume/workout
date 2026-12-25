import SwiftUI
import WorkoutCore

struct RootScreen: View {
    let model: WatchModel

    var body: some View {
        switch model.screen {
        case .idle: IdleScreen(idle: model.idle)
        case .lifting, .editing: LiftingScreen(model: model)
        case .resting: RestScreen(model: model)
        case .restOver: RestOverScreen(model: model)
        case .ready, .going: GoingScreen(model: model)
        case .cardioOver: CardioOverScreen(model: model)
        case .nextSection: NextSectionScreen(model: model)
        case .finished:
            let sets = model.workout?.doneSets ?? 0
            MessageScreen(title: "모두 마쳤어요", note: "오늘 \(model.workout?.head.routineName ?? "")" + (sets > 0 ? " \(sets)세트" : ""),
                          button: "운동 종료", action: model.end)
        case .interrupted:
            MessageScreen(title: "워치 기록이 끝났어요", note: "다른 운동이 시작됐어요", button: "다시 시작", action: model.restart)
        case .missed:
            MessageScreen(title: "\(model.missed?.objectName ?? "운동을")\n재지 못했어요", note: "운동 기록은 그대로예요", button: "이어서 재기", action: model.restart)
        }
    }
}

struct MessageScreen: View {
    let title: String
    let note: String
    var button: String?
    var action: () -> Void = {}

    var body: some View {
        WatchCanvas { u in
            VStack(spacing: 8 * u) {
                Text(title.keepingWords)
                    .font(.system(size: 27 * u, weight: .bold))
                    .lineSpacing(4 * u)
                    .fixedSize(horizontal: false, vertical: true)
                if !note.isEmpty {
                    Text(note)
                        .font(.system(size: 17 * u, weight: .medium))
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                        .frame(height: 25 * u)
                }
            }
            .multilineTextAlignment(.center)
            .padding(.top, 34 * u)
            Spacer(minLength: 0)
            if let button {
                BigButton(title: button, height: 64 * u, fontSize: 22 * u, background: .white, foreground: .ink, action: action)
            }
        }
    }
}

private extension Measure {
    var objectName: String {
        switch self {
        case .strength: "근력운동을"
        case .run: "달리기를"
        case .walk: "걷기를"
        case .cycle: "사이클을"
        }
    }
}

private extension String {
    /// 한글은 단어 중간에서 줄을 바꾸지 않는다.
    var keepingWords: String {
        split(separator: " ").map { $0.map(String.init).joined(separator: "\u{2060}") }.joined(separator: " ")
    }
}

/// 오늘 할 것을 크게 보여준다. 받은 날이 지났으면 오늘 것이 아니므로 보여주지 않는다.
struct IdleScreen: View {
    let idle: WatchSnapshot.Idle?

    var body: some View {
        TimelineView(.everyMinute) { context in
            if let idle, let name = idle.name, !name.isEmpty, idle.date == localDate(context.date) {
                switch idle.state {
                case "done": word("\(name)\n완료", size: 68, lines: 2, background: .blueDeep)
                case "rest": word(name, size: 100, background: .restTrack, foreground: .restYellow)
                default: word(name, size: 100, background: .blue)
                }
            } else {
                MessageScreen(title: "폰에서 시작하세요", note: "")
            }
        }
    }

    /// 화면 한가운데의 큰 글자. 이름이 길면 줄 수를 지키면서 줄인다.
    private func word(_ text: String, size: CGFloat, lines: Int = 1, background: Color, foreground: Color = .white) -> some View {
        WatchCanvas(background: background, top: 22, showsClock: true) { u in
            Text(text)
                .font(.system(size: size * u, weight: .heavy))
                .tracking(-2 * u)
                .lineLimit(lines)
                .minimumScaleFactor(0.25)
                .foregroundStyle(foreground)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }
}

/// 폰과 같은 꼴의 오늘 날짜.
private func localDate(_ date: Date) -> String {
    let day = Calendar(identifier: .gregorian).dateComponents([.year, .month, .day], from: date)
    return String(format: "%04d-%02d-%02d", day.year!, day.month!, day.day!)
}

struct LiftingScreen: View {
    let model: WatchModel
    @State private var crown = 0.0
    @FocusState private var turning: Bool

    var body: some View {
        WatchCanvas { u in
            if let now = model.workout?.now {
                let load = now.exercise.load
                let weight = model.draft == nil ? now.set.weight : model.draft?.weight
                let cardio = load == .cardio
                WatchHeader(name: now.exercise.name, subtitle: cardio ? now.cardioText : "\(now.index + 1)/\(now.exercise.sets.count)세트", restEnd: model.resting?.end, u: u)
                Spacer(minLength: 0)
                HStack(spacing: 8 * u) {
                    if !load.weightless { tile(.weight, weight.map(weightText) ?? "–", "kg", u) }
                    tile(.reps, "\(load.shown(model.draft?.reps ?? now.set.reps))", load.unit, u)
                }
                Spacer(minLength: 0)
                if model.draft != nil {
                    HStack(spacing: 6 * u) {
                        step("−", -1, u).accessibilityLabel("줄이기")
                        BigButton(title: "확인", height: 64 * u, fontSize: 18 * u, radius: 28 * u, background: .watchButton, foreground: .white, action: model.confirm)
                        step("+", 1, u).accessibilityLabel("늘리기")
                    }
                } else if cardio, now.needsPhone {
                    Text("폰에서 정하세요")
                        .font(.system(size: 17 * u, weight: .medium))
                        .frame(height: 64 * u)
                } else if load.isTimed {
                    main("시작", u, model.startTimer)
                } else if now.needsWeight {
                    main("무게 정하기", u) { model.edit(.weight) }
                } else {
                    main("세트 완료", u, model.complete)
                }
            }
        }
        .focusable(model.draft != nil)
        .focused($turning)
        .digitalCrownRotation($crown, from: -10_000, through: 10_000, by: 1, sensitivity: .low, isContinuous: false)
        .onChange(of: crown.rounded()) { old, new in model.step(Int(new - old)) }
        .onChange(of: model.draft != nil) { _, editing in turning = editing }
        // 쉬는 화면에서 바로 고치러 오면 바뀌는 순간이 없다.
        .onAppear { turning = model.draft != nil }
    }

    private func main(_ title: String, _ u: CGFloat, _ action: @escaping () -> Void) -> some View {
        BigButton(title: title, height: 64 * u, fontSize: 22 * u, background: .watchBlue, foreground: .white, action: action)
    }

    private func step(_ title: String, _ by: Int, _ u: CGFloat) -> some View {
        BigButton(title: title, height: 64 * u, fontSize: 32 * u, weight: .semibold, radius: 28 * u, background: .white, foreground: .ink) { model.step(by) }
    }

    private func tile(_ field: WatchModel.Field, _ value: String, _ unit: String, _ u: CGFloat) -> some View {
        Button { model.edit(field) } label: {
            amount(value, unit, size: 54 * u, unitSize: (unit == "kg" ? 19 : 17) * u)
                .lineLimit(1)
                .minimumScaleFactor(0.5)
                .padding(.horizontal, 5 * u)
                .frame(maxWidth: .infinity)
                .frame(height: 84 * u)
                .background(Color.watchTile, in: .rect(cornerRadius: 20 * u))
                .overlay {
                    if model.draft?.field == field { RoundedRectangle(cornerRadius: 20 * u).strokeBorder(.white, lineWidth: 3 * u) }
                }
        }
        .buttonStyle(.plain)
    }
}

struct RestScreen: View {
    let model: WatchModel

    var body: some View {
        WatchCanvas { u in
            if let workout = model.workout, let rest = model.resting, let at = workout.resting {
                WatchHeader(name: at.exercise.name, subtitle: "\(at.index + 1)/\(at.exercise.sets.count)세트 완료", u: u)
                Spacer(minLength: 0)
                VStack(spacing: 6 * u) {
                    // 운동 기록 중에는 손목을 내려도 1초마다 다시 그릴 수 있다. 시스템 타이머 글자는 그때 초를 숨긴다.
                    // 0.02초 늦게 그려 올림한 초가 한 칸 크게 나오지 않게 한다.
                    TimelineView(.periodic(from: rest.end.addingTimeInterval(-3600 + 0.02), by: 1)) { context in
                        VStack(spacing: 6 * u) {
                            Text(clock(remainingSeconds(until: rest.end, now: context.date)))
                                .font(number(96 * u))
                                .monospacedDigit()
                                .foregroundStyle(Color.restYellow)
                                .lineLimit(1)
                                .fixedSize()
                                .frame(height: 84 * u)
                            Capsule().fill(Color.restTrack)
                                .overlay(alignment: .leading) {
                                    let left = rest.end.timeIntervalSince(context.date) / Double(max(rest.total, 1))
                                    Rectangle().fill(Color.restYellow).frame(width: 180 * u * min(1, max(0, left)))
                                }
                                .clipShape(.capsule)
                                .frame(width: 180 * u, height: 6 * u)
                        }
                    }
                    // 누르면 다음 세트를 고친다. 글보다 넓게 눌린다.
                    Button { model.edit(.reps) } label: {
                        Text(workout.nextText)
                            .font(.system(size: 16 * u, weight: .medium))
                            .lineLimit(1)
                            .minimumScaleFactor(0.7)
                            .frame(maxWidth: .infinity)
                            .frame(height: 24 * u)
                            .contentShape(.rect.inset(by: -8 * u))
                    }
                    .buttonStyle(.plain)
                    .accessibilityHint("숫자 고치기")
                }
                Spacer(minLength: 0)
                HStack(spacing: 8 * u) {
                    BigButton(title: "+10초", height: 52 * u, fontSize: 17 * u, weight: .semibold,
                              background: .watchButton, foreground: .white, action: model.extendRest)
                    BigButton(title: "건너뛰기", height: 52 * u, fontSize: 17 * u,
                              background: .restYellow, foreground: .ink, action: model.skipRest)
                }
            }
        }
    }

}

/// 유산소나 버티는 운동을 하는 중. 유산소는 먼저 3초를 세고, 그동안 `취소` 말고 어디를 눌러도 바로 시작한다.
struct GoingScreen: View {
    let model: WatchModel

    var body: some View {
        WatchCanvas { u in
            if let timer = model.workout?.timer, let at = model.workout?.going {
                let hold = at.exercise.load == .time
                let paused = timer.pausedAt != nil
                WatchHeader(name: at.title, subtitle: paused ? "멈춤" : hold ? "\(at.index + 1)/\(at.exercise.sets.count)세트" : at.cardioText, u: u)
                Spacer(minLength: 0)
                if model.screen == .ready {
                    TimelineView(.periodic(from: timer.start.addingTimeInterval(-60 + 0.02), by: 1)) { context in
                        Text("\(max(1, remainingSeconds(until: timer.start, now: context.date)))")
                            .font(number(96 * u))
                            .monospacedDigit()
                            .frame(height: 84 * u)
                    }
                    Text("곧 \(at.exercise.load.shown(at.set.reps))분 시작")
                        .font(.system(size: 16 * u, weight: .medium))
                        .frame(height: 24 * u)
                        .padding(.top, 6 * u)
                    Spacer(minLength: 0)
                    BigButton(title: "취소", height: 52 * u, fontSize: 17 * u, weight: .semibold,
                              background: .watchButton, foreground: .white, action: model.cancelTimer)
                } else {
                    TimelineView(.periodic(from: timer.end.addingTimeInterval(-7200 + 0.02), by: 1)) { context in
                        VStack(spacing: 10 * u) {
                            Text(clock(remainingSeconds(until: timer.end, now: timer.paused ?? context.date)))
                                .font(number((hold ? 96 : 92) * u))
                                .monospacedDigit()
                                .lineLimit(1)
                                .fixedSize()
                                .frame(height: 84 * u)
                            Capsule().fill(Color.watchButton)
                                .overlay(alignment: .leading) {
                                    let left = timer.end.timeIntervalSince(timer.paused ?? context.date) / max(timer.length, 1)
                                    Rectangle().fill(Color.watchBlue).frame(width: 180 * u * min(1, max(0, left)))
                                }
                                .clipShape(.capsule)
                                .frame(width: 180 * u, height: 6 * u)
                        }
                    }
                    .opacity(paused ? 0.55 : 1)
                    Spacer(minLength: 0)
                    HStack(spacing: 8 * u) {
                        BigButton(title: paused ? "마치기" : hold ? "+10초" : "+1분", height: 52 * u, fontSize: 17 * u, weight: .semibold,
                                  background: .watchButton, foreground: .white, action: paused ? model.finishTimer : model.extendTimer)
                        BigButton(title: paused ? "계속" : hold ? "마치기" : "멈춤", height: 52 * u, fontSize: 17 * u,
                                  background: .watchBlue, foreground: .white,
                                  action: paused ? model.resumeTimer : hold ? model.finishTimer : model.pauseTimer)
                    }
                }
            }
        }
        .contentShape(.rect)
        .onTapGesture { if model.screen == .ready { model.beginTimer() } }
    }
}

/// 구간이 바뀌었다. 5초 뒤에 저절로 닫히고, 그동안에도 시간은 흐른다.
struct NextSectionScreen: View {
    let model: WatchModel

    var body: some View {
        WatchCanvas(background: .watchBlue, top: 34) { u in
            if let set = model.nextSection {
                Text("다음 \(set.name ?? "구간")")
                    .font(.system(size: 28 * u, weight: .bold))
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                    .frame(height: 38 * u)
                Spacer(minLength: 0)
                Text(set.speed.map { String(format: "%.1f", $0) } ?? "\(set.reps / 60)")
                    .font(number(84 * u))
                    .monospacedDigit()
                    .frame(height: 84 * u)
                Text(set.speed == nil ? "분" : "km/h, \(set.reps / 60)분")
                    .font(.system(size: 20 * u, weight: .bold))
                    .frame(height: 28 * u)
                Spacer(minLength: 0)
                BigButton(title: "확인", height: 52 * u, fontSize: 17 * u, background: .white, foreground: .blueDeep, action: model.dismissNextSection)
            }
        }
    }
}

struct CardioOverScreen: View {
    let model: WatchModel

    var body: some View {
        WatchCanvas(background: .watchBlue, top: 34) { u in
            if let over = model.cardioOver {
                Text("\(over.name)\n완료")
                    .font(.system(size: 28 * u, weight: .bold))
                    .multilineTextAlignment(.center)
                    .lineLimit(2)
                    .minimumScaleFactor(0.6)
                    .frame(height: 76 * u)
                Spacer(minLength: 0)
                amount("\(over.minutes)", "분", size: 58 * u, unitSize: 18 * u)
                    .frame(height: 60 * u)
                Spacer(minLength: 0)
                BigButton(title: "확인", height: 56 * u, fontSize: 19 * u, background: .white, foreground: .blueDeep, action: model.dismissCardioOver)
            }
        }
    }
}

struct RestOverScreen: View {
    let model: WatchModel

    var body: some View {
        WatchCanvas(background: .restYellow, top: 40) { u in
            Group {
                Text("다음 세트")
                    .font(.system(size: 30 * u, weight: .bold))
                    .frame(height: 40 * u)
                Spacer(minLength: 0)
                if let now = model.workout?.now {
                    HStack(alignment: .firstTextBaseline, spacing: 12 * u) {
                        if !now.exercise.load.weightless { amount(now.set.weight.map(weightText) ?? "–", "kg", size: 58 * u, unitSize: 20 * u) }
                        amount("\(now.exercise.load.shown(now.set.reps))", now.exercise.load.unit, size: 58 * u, unitSize: 18 * u)
                    }
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
                    .frame(height: 60 * u)
                }
                Spacer(minLength: 0)
                BigButton(title: "확인", height: 56 * u, fontSize: 19 * u, background: .ink, foreground: .white, action: model.dismissRestOver)
            }
            .foregroundStyle(Color.ink)
        }
    }
}
