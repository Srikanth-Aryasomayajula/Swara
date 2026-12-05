import { contextBridge, ipcRenderer } from "electron";

// The only bridge between the web app and the desktop shell.
contextBridge.exposeInMainWorld("swaraDesktop", {
  platform: process.platform,
  readPublicPlaylist: (url: string, deep = false) => ipcRenderer.invoke("swara:read-public-playlist", url, deep),
  takeShareLink: () => ipcRenderer.invoke("swara:take-share-link"),
  onShareLink: (fn: (value: string) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, value: string) => fn(value);
    ipcRenderer.on("swara:share-link", handler);
    return () => ipcRenderer.removeListener("swara:share-link", handler);
  },
  setTheme: (theme: "dark" | "light") => ipcRenderer.send("swara:theme", theme),
  setLanguage: (lang: string) => ipcRenderer.send("swara:lang", lang),
  retry: () => ipcRenderer.send("swara:retry"),
  // Discord's "Listening to": what plays (null clears it), and the Settings switch.
  setPresence: process.argv.includes("--swara-discord-configured=1") ? (presence: unknown) => ipcRenderer.send("swara:presence", presence) : undefined,
  setPresenceEnabled: (on: boolean) => ipcRenderer.send("swara:presence-enabled", on),
  // Windows taskbar thumbnail controls
  updateMediaControls: (state: { hasTrack: boolean; playing: boolean; favorite: boolean; labels: { favorite: string; previous: string; play: string; next: string } }) =>
    ipcRenderer.send("swara:media", state),
  onMediaAction: (fn: (action: "toggle" | "next" | "previous" | "favorite") => void) => {
    const handler = (_event: Electron.IpcRendererEvent, action: "toggle" | "next" | "previous" | "favorite") => fn(action);
    ipcRenderer.on("swara:media-action", handler);
    return () => ipcRenderer.removeListener("swara:media-action", handler);
  },
});
