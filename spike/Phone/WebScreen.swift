import SwiftUI
import WebKit

struct WebScreen: UIViewRepresentable {
    let link: PhoneLink

    func makeCoordinator() -> Coordinator { Coordinator(link: link) }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.userContentController.add(context.coordinator, name: "workout")
        let view = WKWebView(frame: .zero, configuration: configuration)
        view.navigationDelegate = context.coordinator
        view.scrollView.contentInsetAdjustmentBehavior = .never
        view.scrollView.isScrollEnabled = false
        let page = Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: "web")!
        view.loadFileURL(page, allowingReadAccessTo: Bundle.main.bundleURL)
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {}

    @MainActor
    final class Coordinator: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
        private let link: PhoneLink

        init(link: PhoneLink) { self.link = link }

        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            guard let body = message.body as? [String: Any] else { return }
            link.handleWeb(body)
        }

        /// 화면이 준비된 뒤부터 이벤트를 웹으로 넘긴다. 그 전에 온 것은 PhoneLink가 모아 둔다.
        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            link.connect { [weak webView] event in
                webView?.callAsyncJavaScript(
                    "window.workoutEvent(event)", arguments: ["event": event], in: nil, in: .page, completionHandler: nil
                )
            }
        }
    }
}
