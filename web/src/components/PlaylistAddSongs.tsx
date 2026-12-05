import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { Artwork } from "./Artwork";
import type { Track } from "../lib/types";
import { useLibrary } from "../stores/library";
import { Modal } from "./Modal";

export function PlaylistAddSongs({ playlistId, onClose }: { playlistId: string; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [tracks, setTracks] = useState<Track[]>([]);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const playlist = useLibrary(s => s.playlists.find(p => p.id === playlistId));
  const add = useLibrary(s => s.addToPlaylist);
  useEffect(() => {
    const term = query.trim();
    const request = new AbortController();
    setTracks([]);
    setStatus("");
    if (!term) return;
    const timeout = setTimeout(async () => {
      setStatus("Searching…");
      try {
        const found = await api.search(term, "song", request.signal);
        if (!request.signal.aborted) {
          setTracks(found);
          setStatus(found.length ? "" : "No songs found.");
        }
      } catch {
        if (!request.signal.aborted) setStatus("Search failed. Try another query.");
      }
    }, 350);
    return () => { clearTimeout(timeout); request.abort(); };
  }, [query]);
  return <Modal open title="Add songs" onClose={onClose}>
    <input type="search" aria-label="Find songs to add" placeholder="Search songs or artists" value={query} autoFocus
      onChange={event => setQuery(event.target.value)} className="mb-3 w-full rounded-xl bg-surface-3 p-3" />
    {status && <p className="text-sm text-fg-2" role="status">{status}</p>}
    <ul className="scroll-area max-h-[50dvh] overflow-y-auto">
      {tracks.map(track => {
        const added = playlist?.tracks.some(entry => entry.id === track.id);
        return <li key={track.id} className="flex items-center gap-2 p-2">
          <Artwork src={track.thumb} className="size-10 shrink-0 rounded-lg" />
          <span className="min-w-0 flex-1">
            <span className="block truncate">{track.title}</span>
            <span className="block truncate text-xs text-fg-2">{track.artist}</span>
          </span>
          <button type="button" disabled={!!added || !!busy} aria-label={added ? `Added ${track.title}` : `Add ${track.title}`}
            className="rounded-full bg-surface-3 px-3 py-1 text-sm disabled:opacity-65" onClick={async () => {
              setBusy(track.id);
              try { await add(playlistId, track); } finally { setBusy(null); }
            }}>{added ? "Added" : busy === track.id ? "Adding…" : "Add"}</button>
        </li>;
      })}
    </ul>
  </Modal>;
}
