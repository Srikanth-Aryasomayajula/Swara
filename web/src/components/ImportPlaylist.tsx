import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { matchTrackList, playlistFromLink, PROVIDERS, readTrackList, type Provider } from "../lib/playlistImport";
import { parsePlaylistFile, readShareLink, SHARE_PROTOCOL } from "../lib/playlistShare";
import { readPublicPlaylist } from "../lib/api";
import { isYouTubeMix, playlistShareUrl, publicPlaylistUrl, type PublicPlaylist } from "../lib/publicPlaylist";
import { desktop } from "../lib/desktop";
import { toast } from "../stores/ui";
import { saveRecoverySource, type PlaylistRecoverySource } from "../lib/playlistRecovery";
import { paths } from "../lib/routes";
import type { Track } from "../lib/types";
import { useLibrary } from "../stores/library";
import { Modal } from "./Modal";
import { SpotifyImport } from "./SpotifyImport";

const field = "w-full rounded-xl bg-surface-2 px-3 py-2 text-sm ring-1 ring-line";
const action = "rounded-full bg-accent px-4 py-2 text-sm font-semibold text-accent-ink disabled:opacity-50";

export function ImportPlaylist({ onClose, incoming = "" }: { onClose: () => void; incoming?: string }) {
  const [provider, setProvider] = useState<Provider>(incoming ? "Swara share" : "YouTube Music");
  const [source, setSource] = useState(incoming);
  const [file, setFile] = useState<File | null>(null);
  const [pasted, setPasted] = useState("");
  const [name, setName] = useState("");
  const [tracks, setTracks] = useState<Track[] | null>(null);
  const [missing, setMissing] = useState<string[]>([]);
  const [excluded, setExcluded] = useState<Set<number>>(new Set());
  const [progress, setProgress] = useState<{ done: number; total: number; eta: number | null } | null>(null);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [scanProgress, setScanProgress] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [browserUrl, setBrowserUrl] = useState("");
  const run = useRef<AbortController | null>(null);
  const capture = useRef<PlaylistRecoverySource | null>(null);
  const createPlaylist = useLibrary((state) => state.createPlaylist);
  const saveExtracted = useLibrary(state => state.saveExtractedPlaylist);
  const navigate = useNavigate();
  const youtube = provider === "YouTube" || provider === "YouTube Music";
  const podcasts = provider === "Apple Podcasts";
  const shared = provider === "Swara share";
  const manualUrl = shared ? null : playlistShareUrl(source);

  function cancelImport() {
    run.current?.abort();
    desktop?.cancelPlaylistScan?.();
  }
  useEffect(() => () => { if (run.current) cancelImport(); }, []);

  function reset(next: Provider) {
    run.current?.abort();
    setProvider(next);
    setSource("");
    setFile(null);
    setPasted("");
    setBrowserUrl("");
    setName("");
    setTracks(null);
    setMissing([]);
    setStatus("");
    setError("");
  }

  async function importPage(list: PublicPlaylist, signal: AbortSignal, automatic = false) {
    if (!list.entries.length) throw new Error("Swara could not read any tracks from this playlist page.");
    setName(list.name.trim().slice(0, 300));
    const total = list.entries.length;
    const began = Date.now();
    setStatus("Matching tracks");
    setProgress({ done: 0, total, eta: null });
    const result = await matchTrackList(list.entries, signal, done => {
      if (!signal.aborted) setProgress({ done, total, eta: done >= Math.min(3, total) ? Math.ceil((Date.now() - began) / 1000 / done * (total - done)) : null });
    }, true, automatic ? 3 : 1);
    signal.throwIfAborted();
    setTracks(result.tracks);
    setMissing(result.missing);
    return result;
  }

  async function readImport(extract = false) {
    const controller = new AbortController();
    run.current = controller;
    capture.current = null;
    setBusy(true);
    setScanProgress("");
    setProgress(null);
    setExcluded(new Set());
    setError("");
    if (!extract) {
      setTracks(null);
      setMissing([]);
      setBrowserUrl("");
    }
    setStatus(extract ? "Extracting songs from the playlist page…" : "Reading playlist…");
    try {
      if (extract) {
        const url = publicPlaylistUrl(browserUrl || source);
        if (!url) throw new Error("Use the full share link from the provider, or import a CSV or TXT export.");
        const page = await readPublicPlaylist(url.href, true, scan => {
          if (controller.signal.aborted) return;
          const count = scan.expected ? scan.found + " / " + scan.expected : scan.found;
          setScanProgress(count + " tracks found · up to " + scan.secondsRemaining + " sec remaining");
          setProgress(scan.expected ? { done: scan.found, total: scan.expected, eta: null } : null);
        });
        controller.signal.throwIfAborted();
        if (!page.entries.length) throw new Error("No songs were visible. Check the playlist's sharing settings or import a CSV or TXT export.");
        capture.current = { url: url.href, expected: page.expected, exposed: page.entries.length };
        setPasted(page.entries.map(track => [track.title, track.artist].filter(Boolean).join(" - ")).join("\n"));
        setScanProgress("");
        const result = await importPage(page, controller.signal, true);
        controller.signal.throwIfAborted();
        const playlistName = page.name.trim().slice(0, 300) || provider + " import";
        setSaving(true);
        setStatus(result.missing.length ? "Saving playlist with tracks that still need a match" : "Saving playlist");
        try {
          const playlist = await saveExtracted(playlistName, result.tracks);
          if (capture.current) saveRecoverySource(playlist.id, capture.current);
          const partial = page.expected && page.expected > page.entries.length
            ? " The provider exposed " + page.entries.length + " of " + page.expected + " tracks." : "";
          const unmatched = result.missing.length ? " " + result.missing.length + " tracks have a Search option." : "";
          toast("Saved " + playlist.name + "." + unmatched + partial);
          navigate(paths.playlist(playlist.id));
          onClose();
        } finally { setSaving(false); }
      } else if (shared || /\.swara-playlist$/i.test(file?.name ?? "") || source.trim().startsWith(SHARE_PROTOCOL)) {
        const list = file ? parsePlaylistFile(await file.text()) : await readShareLink(source);
        controller.signal.throwIfAborted();
        setName(list.name);
        setTracks(list.tracks);
      } else if (source.trim() && !file && !pasted.trim()) {
        const url = playlistShareUrl(source);
        if (!url) throw new Error("Paste a full HTTPS playlist share link.");
        let page: PublicPlaylist;
        try {
          if (youtube || podcasts) {
            const list = await playlistFromLink(url.href, provider, controller.signal).catch(() => null);
            controller.signal.throwIfAborted();
            if (list?.tracks.length) {
              setName(list.name.slice(0, 300));
              setTracks(list.tracks);
              return;
            }
          }
          const readable = publicPlaylistUrl(url.href);
          if (!readable) throw new Error("This share link needs to be opened in your browser.");
          page = await readPublicPlaylist(readable.href);
          capture.current = { url: readable.href, expected: page.expected, exposed: page.entries.length };
          controller.signal.throwIfAborted();
          if (!page.entries.length) throw new Error("Swara could not read the playlist page.");
        } catch (cause) {
          controller.signal.throwIfAborted();
          if (cause instanceof Error && /cancelled/i.test(cause.message)) return;
          setBrowserUrl(url.href);
          setError(isYouTubeMix(url) ? "YouTube did not show a readable Mix queue. Try the watch link or import a regular public playlist." : "Automatic import could not read this playlist. Try extracting titles and artists from the playlist page.");
          return;
        }
        if (page.expected && page.expected > page.entries.length) {
          setBrowserUrl(url.href);
          setError(`The provider showed ${page.expected} tracks and exposed ${page.entries.length}. You can import the available tracks or try to extract the full list.`);
        }
        await importPage(page, controller.signal);
      } else {
        const input = file ? await file.text() : pasted;
        if (/^\s*\{/.test(input)) {
          const list = JSON.parse(input) as Partial<PublicPlaylist> & { format?: string };
          if (list.format === "swara-playlist") {
            const sharedList = parsePlaylistFile(input);
            setName(sharedList.name);
            setTracks(sharedList.tracks);
            return;
          }
          if (list.format !== "swara-browser-playlist" || typeof list.name !== "string" || !Array.isArray(list.entries)) throw new Error("Use a Swara browser capture or a track-list file.");
          if (list.entries.length > 1000) throw new Error("Split this track list into parts of up to 1,000 tracks.");
          const entries = list.entries.flatMap(entry => entry && typeof entry.title === "string" && entry.title.trim()
            ? [{ title: entry.title.trim().slice(0, 300), artist: typeof entry.artist === "string" ? entry.artist.slice(0, 300) : "",
              album: typeof entry.album === "string" ? entry.album.slice(0, 300) : "", duration: typeof entry.duration === "number" && Number.isFinite(entry.duration) ? entry.duration : 0 }]
            : []);
          await importPage({ name: list.name, entries }, controller.signal);
          return;
        }
        const entries = readTrackList(input, file?.name);
        if (!entries.length) throw new Error("Choose a track list file or paste one song per line.");
        if (entries.length > 1000) throw new Error("This file exceeds 1,000 tracks. Split it into smaller lists first.");
        await importPage({ name: name || file?.name.replace(/\.[^.]+$/, "") || provider + " import", entries }, controller.signal);
      }
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error && cause.message !== "Invalid URL" ? cause.message : "The link or file could not be read.");
    } finally {
      if (run.current === controller) {
        run.current = null;
        setBusy(false);
        setStatus("");
      }
    }
  }

  async function save() {
    const selected = tracks?.filter((_, index) => !excluded.has(index)) ?? [];
    if (!selected.length || saving) return;
    if (useLibrary.getState().playlists.some(p => p.name.trim().normalize("NFKC").toLowerCase() === name.trim().normalize("NFKC").toLowerCase())) {
      setError("A playlist with that name already exists. Choose a different name.");
      return;
    }
    setSaving(true);
    try {
      const playlist = await createPlaylist(name, selected);
      if (!playlist) throw new Error("Could not save this playlist.");
      if (capture.current) saveRecoverySource(playlist.id, capture.current);
      navigate(paths.playlist(playlist.id));
      onClose();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={() => { if (!saving) onClose(); }} title="Import playlist">
      <div className="scroll-area grid max-h-[69dvh] gap-3 overflow-y-auto p-1">
        {busy && missing.length > 0 && <section className="rounded-xl bg-surface-2 p-3 text-sm" aria-label="Tracks needing a match">
          <h3 className="font-semibold">{missing.length} tracks need a match</h3>
          <p>These will be added to the playlist with a Search button.</p>
          <ul className="max-h-32 list-disc overflow-y-auto pl-5">
            {missing.map((item, index) => <li key={index}>{item}</li>)}
          </ul>
        </section>}
        <label className="grid gap-1 text-sm">
          Source
          <select className={field} value={provider} disabled={busy || saving} onChange={(event) => reset(event.target.value as Provider)}>
            {PROVIDERS.map((name) => <option key={name}>{name}</option>)}
          </select>
        </label>
        {provider === "Spotify" && <SpotifyImport />}
        <p className="text-sm text-fg-2">
          {shared ? "Paste a Swara link or choose a shared playlist file."
            : "Paste the provider’s share link. You can also use a track-list file or paste tracks."}
        </p>
        <label className="grid gap-1 text-sm">
          Track list file
          <input type="file" accept={shared ? ".swara-playlist,.json" : ".csv,.txt,.tsv,.xml,.swara-playlist,.json"} disabled={busy || saving} key={provider}
            onChange={(event) => {
              const chosen = event.target.files?.[0] ?? null;
              setTracks(null);
              setFile(chosen && chosen.size <= 12 * 1024 * 1024 ? chosen : null);
              setError(chosen && chosen.size > 12 * 1024 * 1024 ? "Choose a file smaller than 12 MB." : "");
            }} />
        </label>
        {!file && <label className="grid gap-1 text-sm">
          Share link
          <textarea className={field} rows={2} value={source} disabled={busy || saving || !!pasted.trim()}
            placeholder={shared ? SHARE_PROTOCOL : "https://"}
            onChange={(event) => { setSource(event.target.value); setTracks(null); setName(""); setError(""); setBrowserUrl(""); }} />
        </label>}
        {!shared && !file && <label className="grid gap-1 text-sm">
          Paste a track list
          <textarea className={field} rows={busy && pasted ? 5 : 2} value={pasted} disabled={busy || saving}
            placeholder="Song title — Artist"
            onChange={(event) => { setPasted(event.target.value); setTracks(null); setError(""); }} />
        </label>}
        {!busy && !saving && (browserUrl || (!file && !pasted.trim() && manualUrl)) && (
          <button type="button" className="rounded-full bg-surface-3 px-4 py-2 text-sm font-medium" onClick={() => void readImport(true)}>
            Extract the songs manually
          </button>
        )}
        {busy ? <div className="grid gap-2">
          <progress aria-label="Playlist import progress" className="w-full" value={progress?.done} max={progress?.total} />
          <p role="status" className="text-sm text-fg-2">{status}{scanProgress ? " · " + scanProgress : progress && !saving ? " · " + progress.done + " / " + progress.total : ""}{progress?.eta != null && !saving ? " · about " + progress.eta + " sec remaining" : ""}</p>
          {!saving && <button type="button" className="text-sm underline" onClick={cancelImport}>Cancel</button>}
        </div> : !tracks && <button type="button" className={action} disabled={saving || (!file && !source.trim() && !pasted.trim())} onClick={() => void readImport()}>
          Import
        </button>}
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        {tracks && !busy && <div className="grid gap-2 border-t border-line pt-3">
          <p className="text-sm">{tracks.length} {tracks.length === 1 ? "track" : "tracks"} ready to import{missing.length ? `, including ${missing.length} without a playable match` : ""}.</p>
          {missing.length > 0 && <details className="text-sm text-fg-2">
            <summary>{missing.length} entries could not be matched</summary>
            <ul className="max-h-24 overflow-y-auto">{missing.map((item, index) => <li key={index}>{item}</li>)}</ul>
          </details>}
          {!!tracks.length && <>
            <ul className="max-h-24 overflow-y-auto text-sm text-fg-2">{tracks.map((track, index) => <li key={track.id + "-" + index}><label className="flex gap-2 py-1"><input type="checkbox" checked={!excluded.has(index)} onChange={event => {
              const next = new Set(excluded);
              if (event.target.checked) next.delete(index);
              else next.add(index);
              setExcluded(next);
            }} />{track.title} · {track.artist}</label></li>)}</ul>
            <label className="grid gap-1 text-sm">Playlist name
              <input className={field} value={name} onChange={(event) => setName(event.target.value)} maxLength={300} />
            </label>
            <button type="button" className={action} disabled={saving || busy || !name.trim() || excluded.size === tracks.length} onClick={() => void save()}>{saving ? "Saving…" : "Import selected tracks"}</button>
          </>}
        </div>}
      </div>
    </Modal>
  );
}
