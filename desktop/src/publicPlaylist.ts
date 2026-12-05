import { BrowserWindow, session } from "electron";
import { providerSnapshotScript, publicPlaylistUrl, type PublicPlaylist } from "../../web/src/lib/publicPlaylist.js";

const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
let active = false;

export async function inspectPublicPlaylist(value: unknown, deep = false): Promise<PublicPlaylist> {
  const url = typeof value === "string" ? publicPlaylistUrl(value) : null;
  if (!url) throw new Error("Use a supported public playlist share link.");
  if (active) throw new Error("A playlist is already being read. Try again shortly.");
  active = true;
  const readerSession = session.fromPartition("swara-public-playlists");
  readerSession.setPermissionRequestHandler((_contents, _permission, finish) => finish(false));
  readerSession.setPermissionCheckHandler(() => false);
  readerSession.on("will-download", stopDownload);
  const screen = new BrowserWindow({ show: true, title: "Swara · Reading public playlist", width: 1150, height: 800, webPreferences: {
    session: readerSession, contextIsolation: true, sandbox: true, nodeIntegration: false,
    backgroundThrottling: false,
  } });
  const contents = screen.webContents;
  contents.setAudioMuted(true);
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  const blockExternal = (event: Electron.Event, destination: string) => {
    if (!publicPlaylistUrl(destination)) event.preventDefault();
  };
  contents.on("will-navigate", blockExternal);
  contents.on("will-redirect", blockExternal);
  try {
    void screen.loadURL(url.href).catch(() => {});
    const script = providerSnapshotScript(deep);
    const entries = new Map<string, PublicPlaylist["entries"][number]>();
    let name = "Imported playlist";
    let expected: number | undefined;
    let stable = 0;
    for (let poll = 0; poll < (deep ? 68 : 34) && !screen.isDestroyed(); poll++) {
      await delay(1200);
      if (!publicPlaylistUrl(contents.getURL()) && contents.getURL() !== url.href) continue;
      const snapshot = await contents.executeJavaScript(script).catch(() => null) as (PublicPlaylist & { advanced: boolean }) | null;
      if (deep) screen.setTitle("Swara - Extracting tracks (" + entries.size + " found)");
      if (!snapshot?.entries.length) continue;
      name = snapshot.name;
      expected = snapshot.expected ?? expected;
      const prior = entries.size;
      for (const track of snapshot.entries) {
        if (entries.size >= 1000) break;
        const key = JSON.stringify([track.title, track.artist]);
        if (!entries.has(key)) entries.set(key, track);
      }
      stable = snapshot.advanced || prior !== entries.size ? 0 : stable + 1;
      if (stable >= (deep ? 5 : 2)) break;
    }
    if (screen.isDestroyed()) throw new Error("Playlist import cancelled.");
    if (!entries.size) throw new Error("The shared page did not expose a public track list.");
    return { name, entries: [...entries.values()], expected };
  } finally {
    if (!screen.isDestroyed()) screen.destroy();
    readerSession.removeListener("will-download", stopDownload);
    await readerSession.clearStorageData().catch(() => {});
    active = false;
  }
}

function stopDownload(event: Electron.Event) {
  event.preventDefault();
}
