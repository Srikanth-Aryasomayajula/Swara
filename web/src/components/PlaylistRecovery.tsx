import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { readPublicPlaylist } from "../lib/api";
import { desktop } from "../lib/desktop";
import { matchTrackList, readTrackList } from "../lib/playlistImport";
import { readRecoverySource, saveRecoverySource, trackLabel } from "../lib/playlistRecovery";
import { paths } from "../lib/routes";
import type { Playlist } from "../lib/types";
import { useLibrary } from "../stores/library";

const button = "rounded-full bg-surface-3 px-3 py-2 text-sm disabled:opacity-50";

export function PlaylistRecovery({ playlist }: { playlist: Playlist }) {
  const [source, setSource] = useState(() => readRecoverySource(playlist.id));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [pasted, setPasted] = useState("");
  const [showPaste, setShowPaste] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const recover = useLibrary(state => state.recoverPlaylistTracks);
  const missing = playlist.tracks.filter(track => track.kind === "reference");
  const hidden = Math.max(0, (source?.expected ?? 0) - (source?.exposed ?? 0));

  function cancel() {
    pending.current?.abort();
    desktop?.cancelPlaylistScan?.();
  }
  useEffect(() => () => { if (pending.current) cancel(); }, []);

  async function retry(mode: "source" | "paste") {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setMessage("Preparing remaining tracks…");
    try {
      const current = useLibrary.getState().playlists.find(item => item.id === playlist.id);
      if (!current) throw new Error("This playlist no longer exists.");
      const playable = new Set(current.tracks.filter(track => track.kind !== "reference").map(trackLabel));
      const known = new Set(current.tracks.map(trackLabel));
      let recoveredPage;
      if (mode === "source" && source) {
        try {
          recoveredPage = await readPublicPlaylist(source.url, true, scan => {
            if (!controller.signal.aborted) setMessage("Reading source · " + scan.found + " tracks found");
          });
        } catch (error) {
          controller.signal.throwIfAborted();
          if (!missing.length) throw error;
          // Even when the provider page is inaccessible, already known titles can be matched again.
        }
      }
      controller.signal.throwIfAborted();
      const available = mode === "paste" ? readTrackList(pasted) : recoveredPage?.entries ?? [];
      if (mode === "paste" && !available.length) throw new Error("Paste one song and artist per line.");
      const entries = new Map(missing.map(track => [trackLabel(track), { title: track.title, artist: track.artist, album: track.album ?? "", duration: track.duration }]));
      for (const entry of available) {
        const label = trackLabel(entry);
        if (!playable.has(label)) entries.set(label, entry);
      }
      if (!entries.size) {
        setMessage("The source did not expose any additional titles. You can paste a track list if you have it.");
        return;
      }
      if (entries.size > 2000) throw new Error("Recover up to 2,000 tracks at a time.");
      const result = await matchTrackList([...entries.values()], controller.signal, done => {
        if (!controller.signal.aborted) setMessage("Matching tracks · " + done + " / " + entries.size);
      }, true, 3);
      controller.signal.throwIfAborted();
      setMessage("Updating playlist…");
      const saved = await recover(playlist.id, result.tracks);
      if (source) {
        const newLabels = new Set(available.map(trackLabel).filter(label => !known.has(label))).size;
        const exposed = Math.max(source.exposed + newLabels, recoveredPage?.entries.length ?? 0);
        const updated = { ...source, exposed, expected: recoveredPage?.expected ?? source.expected };
        saveRecoverySource(playlist.id, updated);
        setSource(updated);
      }
      if (mode === "paste") { setShowPaste(false); setPasted(""); }
      const remaining = saved.tracks.filter(track => track.kind === "reference").length;
      const gained = saved.tracks.length - remaining - playable.size;
      setMessage((gained > 0 ? gained + " more playable tracks. " : "") +
        (remaining ? remaining + " tracks still have a Search button." : "All known titles are playable."));
    } catch (error) {
      if (!controller.signal.aborted) setMessage((error as Error).message);
    } finally {
      if (pending.current === controller) pending.current = null;
      setBusy(false);
    }
  }

  if (!missing.length && !hidden && !message) return null;
  return <section className="mx-4 mb-4 grid gap-2 rounded-xl bg-surface-2 p-4 md:mx-6" aria-label="Remaining tracks">
    <h2 className="font-semibold">Remaining tracks</h2>
    {missing.length > 0 && <>
      <p className="text-sm text-fg-2">{missing.length} tracks were added to the playlist and still need a playable match.</p>
      <ul className="max-h-40 divide-y divide-line overflow-y-auto text-sm">
        {missing.map(track => <li key={track.id} className="flex items-center justify-between gap-3 py-2">
          <span>{[track.title, track.artist].filter(Boolean).join(" — ")}</span>
          <Link className="shrink-0 underline" state={{ playlistReturn: paths.playlist(playlist.id) }}
            to={paths.search + "?" + new URLSearchParams({ q: [track.title, track.artist].filter(Boolean).join(" ") })}>Search</Link>
        </li>)}
      </ul>
    </>}
    {hidden > 0 && <p className="text-sm text-fg-2">The provider did not show the names of {hidden} tracks. Try reading the source again or paste those titles below.</p>}
    {(missing.length > 0 || hidden > 0) && <div className="flex flex-wrap gap-2">
      <button type="button" className={button} disabled={busy} onClick={() => void retry("source")}>Extract the remaining songs manually</button>
      <button type="button" className={button} disabled={busy} onClick={() => setShowPaste(!showPaste)}>Paste remaining tracks</button>
    </div>}
    {showPaste && <form className="grid gap-2" onSubmit={event => { event.preventDefault(); void retry("paste"); }}>
      <label className="grid gap-1 text-sm">Paste a track list
        <textarea rows={4} className="rounded-lg bg-surface-3 p-2" value={pasted} onChange={event => setPasted(event.target.value)} />
      </label>
      <button className={button} disabled={busy || !pasted.trim()}>Match and add tracks</button>
    </form>}
    {message && <p className="text-sm" role="status">{message}</p>}
    {busy && <button type="button" className="w-fit text-sm underline" onClick={cancel}>Cancel</button>}
  </section>;
}
