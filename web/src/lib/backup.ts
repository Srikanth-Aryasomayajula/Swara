import { getT } from "../i18n";
import { usePlayer } from "../player/player";
import { cleanAppearance, currentAppearance, useAppearance, type Appearance } from "../stores/appearance";
import { useListening, type Rating } from "../stores/listening";
import { useLibrary } from "../stores/library";
import { useUi } from "../stores/ui";
import { api, saveFile, type ImportResult } from "./api";
import type { Library } from "./types";

/**
 * Portable backup of a Musike instance: the library plus a few preferences.
 * Version 1 is read by every Musike from this release on; bump `version` only for breaking changes.
 */
export interface Backup {
  format: "swara-backup" | "musike-backup";
  version: 1;
  exportedAt: string;
  app: string;
  library: Library;
  settings?: {
    theme?: "dark" | "light";
    lang?: string;
    appearance?: Partial<Appearance>;
    preferVideo?: boolean;
    quality?: "sd" | "hd";
    autoRadio?: boolean;
    volume?: number;
    ratings?: Record<string, Rating>;
  };
}

export async function createBackup(): Promise<Backup> {
  const library = await api.library();
  const p = usePlayer.getState();
  return {
    format: "swara-backup",
    version: 1,
    exportedAt: new Date().toISOString(),
    app: `Swara ${__APP_VERSION__}`,
    library: { favorites: library.favorites, playlists: library.playlists, history: library.history },
    settings: {
      theme: useUi.getState().theme,
      appearance: currentAppearance(),
      preferVideo: p.preferVideo,
      quality: p.quality,
      autoRadio: p.autoRadio,
      volume: p.volume,
      ratings: useListening.getState().ratings,
    },
  };
}

/** Saves the backup as a file: a download in browsers, "Save as" on desktop, the share sheet on Android. */
export function downloadBackup(backup: Backup): Promise<void> {
  return saveFile(`swara-backup-${backup.exportedAt.slice(0, 10)}.swara.json`, JSON.stringify(backup, null, 2));
}

export async function readBackup(file: File): Promise<Backup> {
  let data: Partial<Backup>;
  try {
    data = JSON.parse(await file.text()) as Partial<Backup>;
  } catch {
    throw new Error(getT().backup.unreadable);
  }
  if (!data?.library || (data.format !== "swara-backup" && data.format !== "musike-backup")) throw new Error(getT().backup.notBackup);
  if (typeof data.version !== "number" || data.version > 1) {
    throw new Error(getT().backup.newer);
  }
  return data as Backup;
}

export function summarize(backup: Backup) {
  const lib = backup.library;
  const playlists = Array.isArray(lib.playlists) ? lib.playlists : [];
  return {
    playlists: playlists.length,
    playlistTracks: playlists.reduce((n, p) => n + (Array.isArray(p.tracks) ? p.tracks.length : 0), 0),
    favorites: Array.isArray(lib.favorites) ? lib.favorites.length : 0,
    history: Array.isArray(lib.history) ? lib.history.length : 0,
    exportedAt: new Date(backup.exportedAt),
  };
}

export async function restoreBackup(backup: Backup, mode: "merge" | "replace", applySettings: boolean): Promise<ImportResult> {
  const result = await api.importLibrary(backup, mode);
  const s = backup.settings;
  if (applySettings && s) {
    const player = usePlayer.getState();
    if (s.theme === "dark" || s.theme === "light") useUi.getState().setTheme(s.theme);
    if (s.appearance && typeof s.appearance === "object") useAppearance.getState().set(cleanAppearance(s.appearance));
    if (typeof s.autoRadio === "boolean") player.setAutoRadio(s.autoRadio);
    if (s.ratings && typeof s.ratings === "object") useListening.setState({ ratings: Object.fromEntries(Object.entries(s.ratings).filter(([, value]) => value === "like" || value === "dislike")) });
    if (typeof s.volume === "number") player.setVolume(s.volume);
    if (s.quality === "sd" || s.quality === "hd") player.setQuality(s.quality);
    if (typeof s.preferVideo === "boolean") player.setPreferVideo(s.preferVideo);
  }
  await useLibrary.getState().load();
  return result;
}
