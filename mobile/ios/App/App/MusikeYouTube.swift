import Foundation
import WebKit

/// Gets a playable stream URL for a video, the job yt-dlp does on a computer.
///
/// Two things make this native rather than JavaScript. First, YouTube bot-checks requests that arrive through the
/// web view's HTTP stack, while the same request from URLSession gets a plain answer. Second, the `ios` client stops
/// serving a stream after the first couple of megabytes (it wants a proof-of-origin token); `VISIONOS` still hands
/// out URLs the phone can read from beginning to end, and it only answers a session that already has a visitor id.
final class MusikeYouTube: NSObject, WKScriptMessageHandler {
    private weak var webView: WKWebView?

    private static let playerURL = URL(string: "https://www.youtube.com/youtubei/v1/player?prettyPrint=false&alt=json")!
    private static let visitorURL = URL(string: "https://www.youtube.com/youtubei/v1/visitor_id?prettyPrint=false")!
    private static let userAgent =
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15"
    /// Clients to try, in order: VISIONOS hands out URLs that need no proof-of-origin token, the others are the
    /// fallbacks YouTube leaves open on some networks.
    private static let clients: [(name: String, version: String, id: String)] = [
        ("VISIONOS", "1.02", "101"),
        ("ANDROID_VR", "1.60.19", "28"),
        ("IOS", "20.10.4", "5"),
    ]
    private static let visitorKey = "musike:visitorData"
    private static let visitorAgeKey = "musike:visitorDataAt"
    private static let visitorTTL: TimeInterval = 24 * 3600

    func attach(_ webView: WKWebView?) {
        self.webView = webView
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "musikeResolve",
              let body = message.body as? [String: Any],
              let request = body["req"] as? Int,
              let id = body["id"] as? String
        else { return }
        resolve(
            videoId: id,
            lang: body["lang"] as? String ?? "en",
            region: body["region"] as? String ?? "US",
            failedURL: body["failedUrl"] as? String
        ) { payload in
            DispatchQueue.main.async { [weak self] in
                guard let json = try? JSONSerialization.data(withJSONObject: payload),
                      let text = String(data: json, encoding: .utf8)
                else { return }
                self?.webView?.evaluateJavaScript("window.__musikeResolve && window.__musikeResolve(\(request), \(text))")
            }
        }
    }

    // MARK: - The two requests

    /// The player, with a visitor id YouTube accepts.
    private func resolve(videoId: String, lang: String, region: String, failedURL: String?, done: @escaping ([String: Any]) -> Void) {
        visitor(lang: lang, region: region, fresh: failedURL != nil) { [weak self] visitorData, guestStatus in
            guard let self else { return }
            let diagnostics = ["\(videoId) \(failedURL == nil ? "initial" : "retry") guest ID: \(guestStatus)"]
            if visitorData.isEmpty && failedURL != nil {
                done(["error": "YouTube didn’t issue a guest ID for the retry.", "diagnostics": diagnostics])
                return
            }
            self.tryClient(videoId: videoId, visitorData: visitorData, lang: lang, region: region, at: 0, failedURL: failedURL, diagnostics: diagnostics, done: done)
        }
    }

    private func tryClient(
        videoId: String, visitorData: String, lang: String, region: String, at index: Int,
        failedURL: String?, diagnostics: [String], done: @escaping ([String: Any]) -> Void
    ) {
        guard index < Self.clients.count else {
            done(["error": "YouTube didn’t provide a usable audio stream.", "diagnostics": diagnostics])
            return
        }
        let client = Self.clients[index]
        let body = playerBody(videoId: videoId, visitorData: visitorData, lang: lang, region: region, client: client)
        post(Self.playerURL, body, client: client) { [weak self] result, transport in
            guard let self else { return }
            let rawStatus = (result?["playabilityStatus"] as? [String: Any])?["status"] as? String ?? ""
            let status = rawStatus.range(of: #"^[A-Z_]{1,40}$"#, options: .regularExpression) == nil ? "unknown" : rawStatus
            let events = diagnostics + ["\(videoId) \(client.name) \(transport) playability \(status)"]
            guard status == "OK" else {
                self.tryClient(videoId: videoId, visitorData: visitorData, lang: lang, region: region, at: index + 1, failedURL: failedURL, diagnostics: events, done: done)
                return
            }
            let details = result?["videoDetails"] as? [String: Any] ?? [:]
            let formats = ((result?["streamingData"] as? [String: Any])?["adaptiveFormats"] as? [[String: Any]] ?? [])
                .filter { ($0["mimeType"] as? String)?.hasPrefix("audio/mp4") == true && $0["url"] != nil }
                .sorted { Self.int($0["bitrate"]) > Self.int($1["bitrate"]) }
            // A new signed URL can still refer to the audio rendition AVPlayer just rejected.
            let failedFormat = failedURL.flatMap { URLComponents(string: $0)?.queryItems?.first { $0.name == "itag" }?.value }
            let available = formats.filter { ($0["url"] as? String) != failedURL }
            let alternate = failedFormat.flatMap { tag in available.first { String(Self.int($0["itag"])) != tag } }
            guard let best = alternate ?? available.first, let url = best["url"] as? String else {
                self.tryClient(videoId: videoId, visitorData: visitorData, lang: lang, region: region, at: index + 1, failedURL: failedURL, diagnostics: events + ["\(videoId) \(client.name): no usable AAC URL"], done: done)
                return
            }
            DispatchQueue.main.async {
                MusikeAudio.remember(url: url, duration: Double(Self.int(details["lengthSeconds"])), userAgent: Self.userAgent)
            }
            done([
                "url": url,
                "mime": best["mimeType"] as? String ?? "audio/mp4",
                "title": details["title"] as? String ?? "",
                "duration": Self.int(details["lengthSeconds"]),
                "diagnostics": events + ["\(videoId) \(client.name): selected AAC format \(Self.int(best["itag"]))"],
            ])
        }
    }

    private func playerBody(
        videoId: String, visitorData: String, lang: String, region: String,
        client chosen: (name: String, version: String, id: String)
    ) -> [String: Any] {
        var client = client(lang: lang, region: region, chosen: chosen)
        client["visitorData"] = visitorData
        client["originalUrl"] = "https://www.youtube.com/watch?v=\(videoId)"
        return [
            "videoId": videoId,
            "racyCheckOk": true,
            "contentCheckOk": true,
            "context": ["client": client],
            "playbackContext": ["contentPlaybackContext": ["html5Preference": "HTML5_PREF_WANTS"]],
        ]
    }

    private func client(lang: String, region: String, chosen: (name: String, version: String, id: String)? = nil) -> [String: Any] {
        let picked = chosen ?? Self.clients[0]
        return [
            "clientName": picked.name,
            "clientVersion": picked.version,
            "hl": lang,
            "gl": region,
            "userAgent": "\(Self.userAgent),gzip(gfe)",
            "platform": "DESKTOP",
        ]
    }

    /// The visitor id YouTube handed this install, kept for a day; a request without one is bot-checked.
    private func visitor(lang: String, region: String, fresh: Bool, done: @escaping (String, String) -> Void) {
        let defaults = UserDefaults.standard
        let age = Date().timeIntervalSince1970 - defaults.double(forKey: Self.visitorAgeKey)
        if !fresh, let cached = defaults.string(forKey: Self.visitorKey), !cached.isEmpty, age < Self.visitorTTL {
            done(cached, "cached")
            return
        }
        post(Self.visitorURL, ["context": ["client": client(lang: lang, region: region)]], client: Self.clients[0]) { json, transport in
            let issued = ((json?["responseContext"] as? [String: Any])?["visitorData"] as? String) ?? ""
            if !issued.isEmpty {
                defaults.set(issued, forKey: Self.visitorKey)
                defaults.set(Date().timeIntervalSince1970, forKey: Self.visitorAgeKey)
                done(issued, "\(transport), issued by YouTube")
                return
            }
            let cached = fresh ? "" : (defaults.string(forKey: Self.visitorKey) ?? "")
            done(cached, "\(transport), \(cached.isEmpty ? "no guest ID" : "using previous guest ID")")
        }
    }

    private func post(_ url: URL, _ body: [String: Any], client: (name: String, version: String, id: String), done: @escaping ([String: Any]?, String) -> Void) {
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 12)
        request.httpMethod = "POST"
        request.httpBody = try? JSONSerialization.data(withJSONObject: body)
        request.setValue("application/json", forHTTPHeaderField: "content-type")
        request.setValue(client.id, forHTTPHeaderField: "X-YouTube-Client-Name")
        request.setValue(client.version, forHTTPHeaderField: "X-YouTube-Client-Version")
        request.setValue("2", forHTTPHeaderField: "X-Goog-Api-Format-Version")
        request.setValue("https://www.youtube.com", forHTTPHeaderField: "Origin")
        request.setValue(Self.userAgent, forHTTPHeaderField: "User-Agent")
        let session = URLSession(configuration: .ephemeral)
        session.dataTask(with: request) { data, response, error in
            if let error = error as NSError? {
                done(nil, "\(error.domain) \(error.code)")
                return
            }
            let http = (response as? HTTPURLResponse)?.statusCode ?? 0
            let json = data.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
            done(json, http == 0 ? "no HTTP response" : "HTTP \(http)")
        }.resume()
        session.finishTasksAndInvalidate()
    }

    private static func int(_ value: Any?) -> Int {
        if let n = value as? Int { return n }
        if let s = value as? String { return Int(s) ?? 0 }
        if let n = value as? NSNumber { return n.intValue }
        return 0
    }
}
