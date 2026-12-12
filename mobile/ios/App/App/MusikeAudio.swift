import AVFoundation
import Capacitor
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
    private static var knownDurations: [String: Double] = [:]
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
    private var requestedPlayback = false
    private var streamURL: URL?
    private var fallbackTask: URLSessionDownloadTask?
    private var fallbackID: UUID?
    private var fallbackFile: URL?
    private var outputVolume: Float = 1
    private var muted = false

    func attach(_ webView: WKWebView?) {
        self.webView = webView
    }

    static func remember(url: String, duration: Double) {
        guard duration > 0 else { return }
        knownDurations[url] = duration
        if knownDurations.count > 40 { knownDurations.removeAll() }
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
            requestedPlayback = false
            player?.pause()
        case "seek":
            seek(body["to"] as? Double ?? 0)
        case "volume":
            outputVolume = Float(body["value"] as? Double ?? 1)
            player?.volume = outputVolume
        case "rate":
            setRate(Float(body["value"] as? Double ?? 1))
        case "muted":
            muted = body["value"] as? Bool ?? false
            player?.isMuted = muted
        default:
            break
        }
    }

    // MARK: - Playback

    private func load(_ link: String, startAt: Double) {
        fallbackID = nil
        fallbackTask?.cancel()
        fallbackTask = nil
        removeItem()
        if let fallbackFile { try? FileManager.default.removeItem(at: fallbackFile) }
        fallbackFile = nil
        streamURL = nil
        requestedPlayback = false
        guard !link.isEmpty else { return }
        guard let url = URL(string: link) else {
            emit("error", ["message": "No stream"])
            return
        }
        let host = url.host?.lowercased() ?? ""
        if url.scheme == "https", host.hasSuffix(".googlevideo.com"), url.path == "/videoplayback" {
            streamURL = url
        }
        knownDuration = Self.knownDurations[link]
        loadItem(url, startAt: startAt)
    }

    private func loadItem(_ url: URL, startAt: Double) {
        let asset = AVURLAsset(url: url)
        reportedFailure = false
        let newItem = AVPlayerItem(asset: asset)
        // Keep a visible amount ahead of the playhead, so the buffered part of the progress bar means something.
        newItem.preferredForwardBufferDuration = 30
        ended = false
        newItem.audioTimePitchAlgorithm = playbackSpeed < 0.5 || playbackSpeed > 4 ? .varispeed : .timeDomain
        let newPlayer = AVPlayer(playerItem: newItem)
        newPlayer.automaticallyWaitsToMinimizeStalling = true
        newPlayer.volume = outputVolume
        newPlayer.isMuted = muted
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
        let status = failedItem.errorLog()?.events.last?.errorStatusCode ?? 0
        let reason: String
        if let url = streamURL {
            streamURL = nil
            let position = CMTimeGetSeconds(failedItem.currentTime())
            loadTemporaryAudio(url, startAt: position.isFinite ? position : 0)
            return
        }
        if (400...599).contains(status) {
            reason = "The audio server returned HTTP \(status)."
        } else if let failure = (error ?? failedItem.error) as NSError? {
            reason = "\(failure.localizedDescription) (\(failure.domain) \(failure.code))"
        } else {
            reason = "The iPhone player could not read this stream."
        }
        emit("error", ["message": reason])
    }

    private func loadTemporaryAudio(_ url: URL, startAt: Double) {
        let id = UUID()
        fallbackID = id
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 30)
        // Request the whole representation in a single transfer so seeks use local data.
        request.setValue("audio/mp4, audio/*", forHTTPHeaderField: "Accept")
        fallbackTask = URLSession.shared.downloadTask(with: request) { [weak self] temporary, response, error in
            let result: Result<URL, Error>
            do {
                if let error { throw error }
                guard let response = response as? HTTPURLResponse else { throw URLError(.badServerResponse) }
                guard response.statusCode == 200 else {
                    throw NSError(domain: "SwaraAudio", code: response.statusCode, userInfo: [
                        NSLocalizedDescriptionKey: "The audio server returned HTTP \(response.statusCode).",
                    ])
                }
                guard let temporary, response.mimeType?.lowercased().hasPrefix("audio/") == true else {
                    throw URLError(.cannotDecodeContentData)
                }
                let filename = "swara-audio-\(id.uuidString).m4a"
                let local = FileManager.default.temporaryDirectory.appendingPathComponent(filename)
                try FileManager.default.moveItem(at: temporary, to: local)
                result = .success(local)
            } catch {
                result = .failure(error)
            }
            DispatchQueue.main.async {
                guard let self, self.fallbackID == id else {
                    if case .success(let local) = result { try? FileManager.default.removeItem(at: local) }
                    return
                }
                self.fallbackTask = nil
                self.fallbackID = nil
                switch result {
                case .success(let local):
                    self.fallbackFile = local
                    self.removeItem()
                    self.loadItem(local, startAt: startAt)
                    if self.requestedPlayback { self.play() }
                case .failure(let error):
                    self.emit("error", ["message": error.localizedDescription])
                }
            }
        }
        fallbackTask?.resume()
    }

    private func duration(from measured: Double) -> Double {
        if let knownDuration { return knownDuration }
        return measured.isFinite ? measured : 0
    }

    private func play() {
        requestedPlayback = true
        guard fallbackTask == nil, !reportedFailure else { return }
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

    private func removeItem() {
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
