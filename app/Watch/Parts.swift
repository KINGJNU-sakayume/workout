import SwiftUI
import WorkoutCore

extension Color {
    init(hex: UInt32) {
        self.init(
            red: Double(hex >> 16 & 0xFF) / 255, green: Double(hex >> 8 & 0xFF) / 255, blue: Double(hex & 0xFF) / 255
        )
    }
    static let ink = Color(hex: 0x142130)
    static let restYellow = Color(hex: 0xE9C46A)
    static let restTrack = Color(hex: 0x3A3424)
    /// 폰의 남색은 검은 바탕에서 보이지 않아 같은 계열의 밝은 색을 쓴다.
    static let watchBlue = Color(hex: 0x2A6496)
    /// 화면 전체를 채울 때만 폰의 남색을 쓴다.
    static let blue = Color(hex: 0x103557)
    static let blueDeep = Color(hex: 0x0A2440)
    static let watchTile = Color(hex: 0x1B242D)
    static let watchButton = Color(hex: 0x26313C)
    static let watchSubtitle = Color(hex: 0xDCE4EA)
}

func clock(_ seconds: Int) -> String {
    String(format: "%d:%02d", seconds / 60, seconds % 60)
}

func number(_ size: CGFloat) -> Font { .custom("BarlowSemiCondensed-Bold", fixedSize: size) }

/// 큰 숫자와 작은 단위.
func amount(_ value: String, _ unit: String, size: CGFloat, unitSize: CGFloat) -> Text {
    let small: Font = unit == "kg" ? number(unitSize) : .system(size: unitSize, weight: .bold)
    return Text("\(Text(value).font(number(size)))\(Text(" \(unit)").font(small))")
}

/// 목업의 258×316 화면을 워치 너비에 비례해 그린다. `u`는 목업의 1px이다.
struct WatchCanvas<Content: View>: View {
    var background: Color = .black
    var top: CGFloat = 26
    var showsClock = false
    @ViewBuilder let content: (CGFloat) -> Content

    var body: some View {
        GeometryReader { geometry in
            let u = geometry.size.width / 258
            VStack(spacing: 0) { content(u) }
                .padding(EdgeInsets(top: top * u, leading: 22 * u, bottom: 22 * u, trailing: 22 * u))
                .frame(width: geometry.size.width, height: geometry.size.height)
        }
        .background(background)
        .foregroundStyle(.white)
        .ignoresSafeArea()
        // 시스템 시계가 운동 이름과 겹친다. 공식 방법이 없어 비공식 설정을 쓴다. 앱스토어에 낼 앱에는 쓰지 않는다.
        ._statusBarHidden(!showsClock)
    }
}

struct BigButton: View {
    let title: String
    let height: CGFloat
    let fontSize: CGFloat
    var weight: Font.Weight = .bold
    var radius: CGFloat?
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
                .background(background, in: .rect(cornerRadius: radius ?? height / 2))
        }
        .buttonStyle(.plain)
    }
}

struct WatchHeader: View {
    let name: String
    let subtitle: String
    /// 쉬는 동안 고칠 때는 작은 글 대신 남은 시간이 흐른다.
    var restEnd: Date?
    let u: CGFloat

    var body: some View {
        VStack(spacing: 0) {
            Text(name)
                .font(.system(size: 25 * u, weight: .bold))
                .tracking(-0.5 * u)
                .lineLimit(1)
                .minimumScaleFactor(14.0 / 19.0)
                .frame(height: 32 * u)
            if let restEnd {
                TimelineView(.periodic(from: restEnd.addingTimeInterval(-3600 + 0.02), by: 1)) { context in
                    Text(clock(remainingSeconds(until: restEnd, now: context.date)))
                        .font(number(24 * u))
                        .monospacedDigit()
                        .foregroundStyle(Color.restYellow)
                        .frame(height: 28 * u)
                }
            } else {
                Text(subtitle)
                    .font(.system(size: 20 * u, weight: .semibold))
                    .foregroundStyle(Color.watchSubtitle)
                    .frame(height: 28 * u)
            }
        }
    }
}
