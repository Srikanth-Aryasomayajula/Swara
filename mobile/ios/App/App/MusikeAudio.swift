import AVFoundation
import Capacitor
import UIKit
import WebKit

/// Plays audio natively, so the music doesn't go through the web view's media stack.
///
/// WKWebView hands media to a separate process that YouTube cuts off after a few hundred kilobytes: the element
/// just pauses, with no error, about fifteen seconds in. AVPlayer uses the app's own network stack instead, which
/// reads the same URL from beginning to end. The web app drives it through the `musikeAudio` handler and gets
/// `window.__musikeAudioEvent(...)` back, so the player code doesn't have to know the difference.
final class MusikeAudio: NSObject, WKScriptMessageHandler {
    private weak var webView: WKWebView?
    /// Durations as YouTube reported them, by stream URL. AVPlayer often guesses twice the real length for these
    /// audio-only streams, which would show a seven-minute song as fourteen.
    private static var streamMetadata: [String: (duration: Double, userAgent: String)] = [:]
    private var player: AVPlayer?
    private var playbackSpeed: Float = 1
    private var item: AVPlayerItem?
    private var knownDuration: Double?
    /// Set once the real end was reported, so a padded stream doesn't end a second time.
    private var ended = false
    private var ticker: Any?
    private var statusObservation: NSKeyValueObservation?
    private var endObserver: NSObjectProtocol?
    private var failureObserver: NSObjectProtocol?
    private var reportedFailure = false

    func attach(_ webView: WKWebView?) {
        self.webView = webView
    }

    static func remember(url: String, duration: Double, userAgent: String) {
        if streamMetadata.count >= 40 { streamMetadata.removeAll(keepingCapacity: true) }
        streamMetadata[url] = (duration, userAgent)
    }

    // MARK: - What the web app sends

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "musikeAudio",
              let body = message.body as? [String: Any],
              let command = body["cmd"] as? String
        else { return }

        switch command {
        case "load":
            load(body["url"] as? String ?? "", startAt: body["startAt"] as? Double ?? 0)
        case "play":
            play()
        case "pause":
            player?.pause()
        case "seek":
            seek(body["to"] as? Double ?? 0)
        case "volume":
            player?.volume = Float(body["value"] as? Double ?? 1)
        case "rate":
            setRate(Float(body["value"] as? Double ?? 1))
        case "muted":
            player?.isMuted = body["value"] as? Bool ?? false
        case "copyPlaybackLog":
            if let text = body["text"] as? String, text.count <= 16_000 {
                UIPasteboard.general.string = text
            }
        default:
            break
        }
    }

    // MARK: - Playback

    private func load(_ link: String, startAt: Double) {
        tearDown()
        guard !link.isEmpty else { return }
        guard let url = URL(string: link), !link.isEmpty else {
            emit("error", ["message": "No stream"])
            return
        }
        let metadata = Self.streamMetadata[link]
        var options: [String: Any] = [:]
        if #available(iOS 16.0, *), let metadata {
            options[AVURLAssetHTTPUserAgentKey] = metadata.userAgent
        }
        let asset = AVURLAsset(url: url, options: options)
        let host = url.host ?? "local media"
        emit("diagnostic", ["message": "AVPlayer opened \(host), User-Agent: \(options.isEmpty ? "system default" : "matched to resolver")"])
        reportedFailure = false
        let newItem = AVPlayerItem(asset: asset)
        knownDuration = metadata.flatMap { $0.duration > 0 ? $0.duration : nil }
        // Keep a visible amount ahead of the playhead, so the buffered part of the progress bar means something.
        newItem.preferredForwardBufferDuration = 30
        ended = false
        newItem.audioTimePitchAlgorithm = playbackSpeed < 0.5 || playbackSpeed > 4 ? .varispeed : .timeDomain
        let newPlayer = AVPlayer(playerItem: newItem)
        newPlayer.automaticallyWaitsToMinimizeStalling = true
        newPlayer.volume = player?.volume ?? 1
        player = newPlayer
        item = newItem

        statusObservation = newItem.observe(\.status, options: [.initial, .new]) { [weak self] item, _ in
            guard let self, self.item === item else { return }
            switch item.status {
            case .readyToPlay:
                let seconds = CMTimeGetSeconds(item.duration)
                self.emit("ready", ["duration": self.duration(from: seconds)])
                if startAt > 0 { self.seek(startAt) }
            case .failed:
                self.reportFailure(item, error: item.error)
            default:
                break
            }
        }
        failureObserver = NotificationCenter.default.addObserver(
            forName: .AVPlayerItemFailedToPlayToEndTime, object: newItem, queue: .main
        ) { [weak self] notification in
            guard let failedItem = notification.object as? AVPlayerItem else { return }
            self?.reportFailure(failedItem, error: notification.userInfo?[AVPlayerItemFailedToPlayToEndTimeErrorKey] as? Error)
        }
        endObserver = NotificationCenter.default.addObserver(
            forName: .AVPlayerItemDidPlayToEndTime, object: newItem, queue: .main
        ) { [weak self] _ in
            self?.emit("ended")
        }
        ticker = newPlayer.addPeriodicTimeObserver(forInterval: CMTime(seconds: 0.5, preferredTimescale: 600), queue: .main) { [weak self] time in
            guard let self, let item = self.item else { return }
            let position = CMTimeGetSeconds(time)
            self.emit("time", [
                "position": position,
                "duration": self.duration(from: CMTimeGetSeconds(item.duration)),
                "buffered": self.bufferedEnd(),
            ])
            // These audio streams carry silence past the song, and AVPlayer only calls it finished at the very end
            // of the file. The track really ends where YouTube says it does.
            if let known = self.knownDuration, !self.ended, position >= known - 0.5 {
                self.ended = true
                self.player?.pause()
                self.emit("ended")
            }
        }
    }

    private func reportFailure(_ failedItem: AVPlayerItem, error: Error?) {
        guard Thread.isMainThread else {
            DispatchQueue.main.async { [weak self] in self?.reportFailure(failedItem, error: error) }
            return
        }
        guard failedItem === item, !reportedFailure else { return }
        reportedFailure = true
        let event = failedItem.errorLog()?.events.last
        let status = event?.errorStatusCode ?? 0
        let failure = (error ?? failedItem.error) as NSError?
        let underlying = failure?.userInfo[NSUnderlyingErrorKey] as? NSError
        let details = [
            failure.map { "\($0.domain) \($0.code): \($0.localizedDescription)" },
            underlying.map { "underlying \($0.domain) \($0.code): \($0.localizedDescription)" },
            event.map { "media log \($0.errorDomain) \($0.errorStatusCode)" },
        ].compactMap { $0 }.joined(separator: " | ")
        emit("diagnostic", ["message": details.isEmpty ? "AVPlayer failed without an error code." : "AVPlayer failed: \(details)"])
        let reason: String
        if (400...599).contains(status) {
            reason = "The audio server returned HTTP \(status)."
        } else if let failure {
            reason = "\(failure.localizedDescription) (\(failure.domain) \(failure.code))"
        } else {
            reason = "The iPhone player could not read this stream."
        }
        emit("error", ["message": reason])
    }

    private func duration(from measured: Double) -> Double {
        if let knownDuration { return knownDuration }
        return measured.isFinite ? measured : 0
    }

    private func play() {
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playback, mode: .default)
        try? session.setActive(true)
        player?.playImmediately(atRate: playbackSpeed)
        emit("playing")
    }

    private func setRate(_ speed: Float) {
        guard speed.isFinite, (0.25...5).contains(speed) else { return }
        playbackSpeed = speed
        item?.audioTimePitchAlgorithm = speed < 0.5 || speed > 4 ? .varispeed : .timeDomain
        if let player, player.timeControlStatus != .paused { player.rate = speed }
    }

    private func seek(_ to: Double) {
        guard let player else { return }
        player.seek(
            to: CMTime(seconds: max(0, to), preferredTimescale: 600),
            toleranceBefore: .zero,
            toleranceAfter: .zero
        ) { [weak self] finished in
            guard finished else { return }
            // AVPlayer reports the old position until the seek lands; the web side waits for this.
            self?.emit("seeked", ["position": to])
        }
    }

    private func bufferedEnd() -> Double {
        guard let range = item?.loadedTimeRanges.last?.timeRangeValue else { return 0 }
        return CMTimeGetSeconds(CMTimeAdd(range.start, range.duration))
    }

    private func tearDown() {
        if let ticker { player?.removeTimeObserver(ticker) }
        ticker = nil
        statusObservation = nil
        if let endObserver { NotificationCenter.default.removeObserver(endObserver) }
        endObserver = nil
        if let failureObserver { NotificationCenter.default.removeObserver(failureObserver) }
        failureObserver = nil
        player?.pause()
        player = nil
        item = nil
    }

    private func emit(_ event: String, _ payload: [String: Any] = [:]) {
        guard let data = try? JSONSerialization.data(withJSONObject: payload),
              let json = String(data: data, encoding: .utf8)
        else { return }
        let js = "window.__musikeAudioEvent && window.__musikeAudioEvent('\(event)', \(json))"
        if Thread.isMainThread {
            webView?.evaluateJavaScript(js)
        } else {
            DispatchQueue.main.async { [weak self] in self?.webView?.evaluateJavaScript(js) }
        }
    }
}
