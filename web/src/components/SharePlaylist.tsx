import { useState } from "react";
import { saveFile, shareText } from "../lib/api";
import { createShareLink, playlistFile, playlistText } from "../lib/playlistShare";
import type { Playlist } from "../lib/types";
import { toast } from "../stores/ui";
import { Modal } from "./Modal";

export function SharePlaylist({ playlist, onClose }: { playlist: Playlist; onClose: () => void }) {
  const [message, setMessage] = useState("");
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const title = playlist.name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").slice(0, 70) || "Playlist";
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setMessage("");
    try { await action(); }
    catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) setMessage((error as Error).message);
    } finally { setBusy(false); }
  };
  return <Modal open onClose={onClose} title="Share playlist">
    <div className="grid gap-2">
      <button disabled={busy} className="rounded-xl bg-surface-3 px-4 py-3 text-left" onClick={() => void run(async () => {
        const copied = await shareText(playlist.name, playlistText(playlist));
        if (copied) toast("Track list copied");
      })}>Share track list <span className="block text-xs text-fg-2">Anyone can open the YouTube links.</span></button>
      <button disabled={busy} className="rounded-xl bg-surface-3 px-4 py-3 text-left" onClick={() => void run(async () => {
        const url = await createShareLink(playlist);
        setLink(url);
        try { await navigator.clipboard.writeText(url); toast("Swara link copied"); }
        catch { setMessage("Select and copy the link below."); }
      })}>Copy Swara link <span className="block text-xs text-fg-2">Recipients can open or paste this link in Swara.</span></button>
      {link && <label className="grid gap-1 text-xs text-fg-2">Swara link<input readOnly value={link} onFocus={(event) => event.target.select()} className="w-full rounded-lg bg-surface-2 p-2" /></label>}
      <button disabled={busy} className="rounded-xl bg-surface-3 px-4 py-3 text-left" onClick={() => void run(() =>
        saveFile(`${title}.swara-playlist`, playlistFile(playlist))
      )}>Share playlist file <span className="block text-xs text-fg-2">Full track list for importing into Swara.</span></button>
      {message && <p role="status" className="text-sm text-fg-2">{message}</p>}
    </div>
  </Modal>;
}
