import SwiftUI
import WorkoutCore

extension Color {
    init(hex: UInt32) {
        self.init(
            red: Double(hex >> 16 & 0xFF) / 255, green: Double(hex >> 8 & 0xFF) / 255, blue: Double(hex & 0xFF) / 255
        )
    }
    static let ink = Color(hex: 0x14202B)
    static let restYellow = Color(hex: 0xFFC61A)
    static let restTrack = Color(hex: 0x3A3320)
    static let watchBlue = Color(hex: 0x2F62F0)
    static let watchTile = Color(hex: 0x1B242D)
    static let watchButton = Color(hex: 0x26313C)
    static let watchSubtitle = Color(hex: 0xDCE4EA)
}

func number(_ size: CGFloat) -> Font { .custom("BarlowSemiCondensed-Bold", fixedSize: size) }

/// 목업의 258×316 화면을 워치 너비에 비례해 그린다. `u`는 목업의 1px이다.
struct WatchCanvas<Content: View>: View {
    var background: Color = .black
    var top: CGFloat = 26
    @ViewBuilder let content: (CGFloat) -> Content

    var body: some View {
        GeometryReader { geometry in
            let u = geometry.size.width / 258
            content(u)
                .padding(EdgeInsets(top: top * u, leading: 22 * u, bottom: 22 * u, trailing: 22 * u))
                .frame(width: geometry.size.width, height: geometry.size.height)
        }
        .background(background)
        .ignoresSafeArea()
        // 시스템 시계가 운동 이름과 겹친다. 공식 방법이 없어 비공식 설정을 쓴다. 앱스토어에 낼 앱에는 쓰지 않는다.
        ._statusBarHidden(true)
    }
}

struct PillButton: View {
    let title: String
    let height: CGFloat
    let fontSize: CGFloat
    var weight: Font.Weight = .bold
    let background: Color
    let foreground: Color
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(title)
                .font(.system(size: fontSize, weight: weight))
                .foregroundStyle(foreground)
                .frame(maxWidth: .infinity)
                .frame(height: height)
                .background(background, in: .capsule)
        }
        .buttonStyle(.plain)
    }
}

struct WatchHeader: View {
    let subtitle: String
    let u: CGFloat

    var body: some View {
        VStack(spacing: 0) {
            Text("레그 익스텐션")
                .font(.system(size: 25 * u, weight: .bold))
                .tracking(-0.5 * u)
                .lineLimit(1)
                .minimumScaleFactor(14.0 / 19.0)
                .frame(height: 32 * u)
            Text(subtitle)
                .font(.system(size: 20 * u, weight: .semibold))
                .foregroundStyle(Color.watchSubtitle)
                .frame(height: 28 * u)
        }
        .foregroundStyle(.white)
    }
}

private func clock(_ seconds: Int) -> String {
    String(format: "%d:%02d", seconds / 60, seconds % 60)
}

struct RestScreen: View {
    let rest: RestMessage
    let extend: () -> Void
    let skip: () -> Void

    var body: some View {
        WatchCanvas { u in
            VStack(spacing: 0) {
                WatchHeader(subtitle: "2/3세트 완료", u: u)
                Spacer(minLength: 0)
                VStack(spacing: 6 * u) {
                    // 운동 기록 중에는 손목을 내려도 1초마다 다시 그릴 수 있다. 시스템 타이머 글자는 그때 초를 숨긴다.
                    // 0.02초 늦게 그려 올림한 초가 한 칸 크게 나오지 않게 한다.
                    TimelineView(.periodic(from: rest.endsAt.addingTimeInterval(-3600 + 0.02), by: 1)) { context in
                        VStack(spacing: 6 * u) {
                            Text(clock(remainingSeconds(until: rest.endsAt, now: context.date)))
                                .font(number(96 * u))
                                .monospacedDigit()
                                .foregroundStyle(Color.restYellow)
                                .lineLimit(1)
                                .fixedSize()
                                .frame(height: 84 * u)
                            Capsule().fill(Color.restTrack)
                                .overlay(alignment: .leading) {
                                    let left = rest.endsAt.timeIntervalSince(context.date) / Double(max(rest.total, 1))
                                    Rectangle().fill(Color.restYellow).frame(width: 180 * u * min(1, max(0, left)))
                                }
                                .clipShape(.capsule)
                                .frame(width: 180 * u, height: 6 * u)
                        }
                    }
                    Text(rest.next)
                        .font(.system(size: 16 * u, weight: .medium))
                        .foregroundStyle(.white)
                        .frame(height: 24 * u)
                }
                Spacer(minLength: 0)
                HStack(spacing: 8 * u) {
                    PillButton(title: "+10초", height: 52 * u, fontSize: 17 * u, weight: .semibold,
                               background: .watchButton, foreground: .white, action: extend)
                    PillButton(title: "건너뛰기", height: 52 * u, fontSize: 17 * u,
                               background: .restYellow, foreground: .ink, action: skip)
                }
            }
        }
    }
}

struct RestOverScreen: View {
    let dismiss: () -> Void

    var body: some View {
        WatchCanvas(background: .restYellow, top: 40) { u in
            VStack(spacing: 0) {
                Text("다음 세트")
                    .font(.system(size: 30 * u, weight: .bold))
                    .frame(height: 40 * u)
                Spacer(minLength: 0)
                HStack(alignment: .firstTextBaseline, spacing: 12 * u) {
                    Text("40").font(number(58 * u)) + Text(" kg").font(number(20 * u))
                    Text("12").font(number(58 * u)) + Text(" 회").font(.system(size: 18 * u, weight: .bold))
                }
                .frame(height: 60 * u)
                Spacer(minLength: 0)
                PillButton(title: "확인", height: 56 * u, fontSize: 19 * u,
                           background: .ink, foreground: .white, action: dismiss)
            }
            .foregroundStyle(Color.ink)
        }
    }
}

/// 건너뛰거나 다 쉰 뒤 돌아오는 화면. 시험판에서는 모양만 있고 세트 완료와 숫자 고치기는 폰에서 한다.
struct LiftingScreen: View {
    var body: some View {
        WatchCanvas { u in
            VStack(spacing: 0) {
                WatchHeader(subtitle: "2/3세트", u: u)
                Spacer(minLength: 0)
                HStack(spacing: 8 * u) {
                    tile(Text("40").font(number(54 * u)) + Text(" kg").font(number(19 * u)), u)
                    tile(Text("12").font(number(54 * u)) + Text(" 회").font(.system(size: 17 * u, weight: .bold)), u)
                }
                Spacer(minLength: 0)
                Text("세트 완료")
                    .font(.system(size: 22 * u, weight: .bold))
                    .frame(maxWidth: .infinity)
                    .frame(height: 64 * u)
                    .background(Color.watchBlue, in: .capsule)
            }
            .foregroundStyle(.white)
        }
    }

    private func tile(_ text: Text, _ u: CGFloat) -> some View {
        text
            .lineLimit(1)
            .frame(maxWidth: .infinity)
            .frame(height: 84 * u)
            .background(Color.watchTile, in: .rect(cornerRadius: 20 * u))
    }
}
