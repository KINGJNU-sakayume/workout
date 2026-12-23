import SwiftUI
import WebKit

struct WebScreen: UIViewRepresentable {
    func makeCoordinator() -> Bridge { Bridge() }

    func makeUIView(context: Context) -> UIView {
        let configuration = WKWebViewConfiguration()
        configuration.userContentController.addScriptMessageHandler(context.coordinator, contentWorld: .page, name: "workout")
        let web = PlainKeyboardWebView(frame: .zero, configuration: configuration)
        web.navigationDelegate = context.coordinator
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.scrollView.isScrollEnabled = false
        web.isOpaque = false
        web.backgroundColor = .clear
        #if DEBUG
        web.isInspectable = true
        #endif

        // 키보드가 올라오면 화면을 그 위까지만 두어 메모 저장 버튼이 가려지지 않게 한다.
        let container = UIView()
        container.backgroundColor = UIColor(named: "Ground")
        container.keyboardLayoutGuide.usesBottomSafeArea = false
        container.addSubview(web)
        web.translatesAutoresizingMaskIntoConstraints = false
        NSLayoutConstraint.activate([
            web.topAnchor.constraint(equalTo: container.topAnchor),
            web.leadingAnchor.constraint(equalTo: container.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: container.trailingAnchor),
            web.bottomAnchor.constraint(equalTo: container.keyboardLayoutGuide.topAnchor),
        ])
        context.coordinator.load(web)
        return container
    }

    func updateUIView(_ view: UIView, context: Context) {}
}

/// 키보드 위의 화살표 줄을 뺀다. 글 칸이 하나뿐이라 쓸 일이 없다.
private final class PlainKeyboardWebView: WKWebView {
    override var inputAccessoryView: UIView? { nil }
}
