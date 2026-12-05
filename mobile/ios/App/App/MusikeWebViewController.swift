import Capacitor
import UIKit
import SafariServices
import WebKit

/// The app's web view: Capacitor's own, plus the two bridges iOS needs that Android has in its Java code —
/// the lock screen (MusikePlayback) and resolving a stream URL (MusikeYouTube).
final class MusikeWebViewController: CAPBridgeViewController {
    private let playback = MusikePlayback()
    private let youtube = MusikeYouTube()
    private let audio = MusikeAudio()

    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(SwaraPlaylistReaderPlugin())
        // Capacitor replaces the web view's userContentController after the configuration is built, so the handlers
        // are added here, once the web view exists.
        webView?.configuration.userContentController.add(playback, name: "musikeMedia")
        webView?.configuration.userContentController.add(youtube, name: "musikeResolve")
        webView?.configuration.userContentController.add(audio, name: "musikeAudio")
        playback.attach(webView)
        youtube.attach(webView)
        audio.attach(webView)
        // Swipe from the left edge goes back, like the Android back button: dialogs close, then pages.
        webView?.allowsBackForwardNavigationGestures = true
    }
}

@objc(SwaraPlaylistReaderPlugin)
final class SwaraPlaylistReaderPlugin: CAPPlugin, CAPBridgedPlugin, WKNavigationDelegate {
    let identifier = "SwaraPlaylistReaderPlugin"
    let jsName = "SwaraPlaylistReader"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "read", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openBrowser", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openSignIn", returnType: CAPPluginReturnPromise)
    ]
    private var reader: WKWebView?
    private var readerPanel: UIView?
    private var entries: [[String: Any]] = []
    private var seen = Set<String>()
    private var expected: Int?
    private let hosts: Set<String> = [
        "music.amazon.com", "music.amazon.in", "music.amazon.de", "music.amazon.co.uk", "music.amazon.ca",
        "music.amazon.fr", "music.amazon.it", "music.amazon.es", "music.amazon.co.jp", "music.amazon.com.au",
        "music.amazon.com.br", "music.amazon.com.mx",
        "open.spotify.com", "music.apple.com",
        "podcasts.apple.com", "spotify.link", "www.youtube.com", "music.youtube.com", "youtu.be",
        "www.jiosaavn.com", "jiosaavn.com", "www.saavn.com", "saavn.com", "jiosaavn.app.link",
        "wynk.in", "www.wynk.in", "gaana.com", "www.gaana.com", "gaana.page.link",
        "hungama.com", "www.hungama.com", "deezer.com", "www.deezer.com", "link.deezer.com", "deezer.page.link",
        "tidal.com", "www.tidal.com", "listen.tidal.com", "qobuz.com", "www.qobuz.com", "play.qobuz.com", "open.qobuz.com",
        "soundcloud.com", "www.soundcloud.com", "on.soundcloud.com", "m.soundcloud.com",
        "pandora.com", "www.pandora.com", "audiomack.com", "www.audiomack.com", "audiomack.page.link",
        "napster.com", "www.napster.com", "app.napster.com", "play.napster.com", "bandcamp.com"
    ]

    private func isHTTPS(_ url: URL) -> Bool {
        return url.scheme == "https" && url.port == nil && url.user == nil && url.password == nil && url.host != nil
    }

    private func allowed(_ url: URL) -> Bool {
        guard isHTTPS(url), let host = url.host?.lowercased() else { return false }
        return hosts.contains(host) || host.range(of: #"^[a-z0-9-]+\.bandcamp\.com$"#, options: .regularExpression) != nil
    }

    @objc func openBrowser(_ call: CAPPluginCall) {
        guard let text = call.getString("url"), let url = URL(string: text), isHTTPS(url) else {
            call.reject("Use a valid HTTPS playlist link.")
            return
        }
        DispatchQueue.main.async {
            guard let parent = self.bridge?.viewController else {
                call.reject("No browser could open this link.")
                return
            }
            parent.present(SFSafariViewController(url: url), animated: true) { call.resolve() }
        }
    }

    @objc func openSignIn(_ call: CAPPluginCall) {
        // URL.path drops the trailing slash. Check the original path component and preserve the sign-in fragment.
        guard let text = call.getString("url"),
              let components = URLComponents(string: text),
              components.percentEncodedPath == "/signin/",
              let url = components.url, isHTTPS(url) else {
            call.reject("Invalid Swara sign-in URL.")
            return
        }
        DispatchQueue.main.async {
            UIApplication.shared.open(url) { opened in
                if opened { call.resolve() }
                else { call.reject("Open your browser to finish signing in.") }
            }
        }
    }

    private weak var readerStatus: UILabel?

    @objc func read(_ call: CAPPluginCall) {
        guard let text = call.getString("url"), let url = URL(string: text), allowed(url),
              let script = call.getString("script"), script.count <= 20000 else {
            call.reject("Use a supported public playlist share link.")
            return
        }
        DispatchQueue.main.async {
            guard self.reader == nil, let parent = self.bridge?.viewController?.view else {
                call.reject("A playlist is already being read.")
                return
            }
            let configuration = WKWebViewConfiguration()
            configuration.websiteDataStore = .nonPersistent()
            configuration.mediaTypesRequiringUserActionForPlayback = .all
            let web = WKWebView(frame: .zero, configuration: configuration)
            web.navigationDelegate = self
            let panel = UIView()
            panel.backgroundColor = .systemBackground
            let cancel = UIButton(type: .system)
            cancel.setTitle("Cancel playlist reading", for: .normal)
            cancel.addAction(UIAction { [weak self, weak web] _ in
                if let web { self?.finish(call, web, nil, "Playlist import cancelled.") }
            }, for: .touchUpInside)
            let status = UILabel()
            status.font = .preferredFont(forTextStyle: .footnote)
            status.textAlignment = .center
            let progress = UIActivityIndicatorView(style: .medium)
            progress.startAnimating()
            let stack = UIStackView(arrangedSubviews: [status, progress, cancel, web])
            self.readerStatus = status
            stack.axis = .vertical
            panel.translatesAutoresizingMaskIntoConstraints = false
            stack.translatesAutoresizingMaskIntoConstraints = false
            panel.addSubview(stack)
            parent.addSubview(panel)
            NSLayoutConstraint.activate([
                panel.leadingAnchor.constraint(equalTo: parent.leadingAnchor),
                panel.trailingAnchor.constraint(equalTo: parent.trailingAnchor),
                panel.topAnchor.constraint(equalTo: parent.topAnchor),
                panel.bottomAnchor.constraint(equalTo: parent.bottomAnchor),
                stack.leadingAnchor.constraint(equalTo: panel.leadingAnchor),
                stack.trailingAnchor.constraint(equalTo: panel.trailingAnchor),
                stack.topAnchor.constraint(equalTo: panel.safeAreaLayoutGuide.topAnchor),
                stack.bottomAnchor.constraint(equalTo: panel.safeAreaLayoutGuide.bottomAnchor),
                cancel.heightAnchor.constraint(equalToConstant: 44)
            ])
            self.readerPanel = panel
            self.reader = web
            web.load(URLRequest(url: url))
            self.poll(call, web, script, 0, 0, "Imported playlist")
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if let frame = action.targetFrame, !frame.isMainFrame { decisionHandler(.allow); return }
        guard action.targetFrame != nil, let url = action.request.url, allowed(url) else {
            decisionHandler(.cancel)
            return
        }
        decisionHandler(.allow)
    }

    private func poll(_ call: CAPPluginCall, _ web: WKWebView, _ script: String, _ count: Int, _ stable: Int, _ name: String) {
        guard reader === web else { return }
        let deep = call.getBool("deep") ?? false
        let limit = deep ? 68 : 34
        let remaining = max(1, Int(ceil(Double(limit - count) * 1.2)))
        readerStatus?.text = "Reading playlist · " + String(entries.count) + " found · up to " + String(remaining) + " s"
        if count >= limit || stable >= (deep ? 5 : 2) {
            var result: [String: Any] = ["name": name, "entries": entries]
            if let expected { result["expected"] = expected }
            finish(call, web, entries.isEmpty ? nil : result, "The shared page did not expose a public track list.")
            return
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.2) {
            guard self.reader === web else { return }
            guard let url = web.url, self.allowed(url) else {
                self.poll(call, web, script, count + 1, stable, name)
                return
            }
            web.evaluateJavaScript(script) { result, _ in
                guard self.reader === web else { return }
                guard let list = result as? [String: Any], let visible = list["entries"] as? [[String: Any]], !visible.isEmpty else {
                    self.poll(call, web, script, count + 1, stable, name)
                    return
                }
                let before = self.entries.count
                self.expected = list["expected"] as? Int ?? self.expected
                for track in visible {
                    if self.entries.count >= 1000 { break }
                    guard let title = track["title"] as? String, let artist = track["artist"] as? String else { continue }
                    if self.seen.insert(title + "\n" + artist).inserted { self.entries.append(track) }
                }
                let moving = list["advanced"] as? Bool == true || self.entries.count != before
                self.poll(call, web, script, count + 1, moving ? 0 : stable + 1, list["name"] as? String ?? name)
            }
        }
    }

    private func finish(_ call: CAPPluginCall, _ web: WKWebView, _ result: [String: Any]?, _ message: String) {
        guard reader === web else { return }
        reader = nil
        entries.removeAll()
        seen.removeAll()
        expected = nil
        web.stopLoading()
        readerPanel?.removeFromSuperview()
        readerPanel = nil
        if let result { call.resolve(result) }
        else { call.reject(message) }
    }
}
