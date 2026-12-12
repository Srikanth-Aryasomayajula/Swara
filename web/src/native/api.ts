import { Capacitor, registerPlugin } from "@capacitor/core";
import { providerSnapshotScript, type PlaylistScanProgress, type PublicPlaylist } from "../lib/publicPlaylist";
import { Directory, Encoding, Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import {
  album as albumPage,
  ALBUM_ID,
  artist as artistPage,
  ARTIST_ID,
  GENRE_ID,
  genre as genrePage,
  genreArtists,
  genres,
  searchAlbums,
  searchArtists,
  youtubePlaylist,
  YT_PLAYLIST_ID,
} from "../../../server/src/browse";
import { appleEpisodes } from "../../../server/src/podcasts";
import { nativeFetch } from "./http";
import { msg, tr, type MsgKey } from "../../../server/src/i18n";
import * as library from "../../../server/src/library";
import { loudnessOf } from "../../../server/src/directAudio";
import { lyricsFor } from "../../../server/src/lyrics";
import { findVideoFor, radio, search, suggestions } from "../../../server/src/search";
import { HttpError, VIDEO_ID } from "../../../server/src/types";
import { getLang, getT } from "../i18n";
import { ApiError, type SwaraApi, type SystemInfo } from "../lib/apiTypes";
import type { Track } from "../lib/types";
import "./android";
import { media } from "./media";
import { nativeFile, nativeStorage } from "./storage";
import { recap, recordListen, sanitizeListen, useStatsStorage } from "../../../server/src/stats";
import { forgetUrl, resolveAudio, resolveVideo } from "./streams";

// The Android backend: the Musike server's own code (search, genres, artists, albums, library), running on the
// phone instead of behind HTTP. The build swaps lib/api.ts for this module (see vite.config.ts).
export * from "../lib/apiTypes";

library.useLibraryStorage(nativeStorage);
useStatsStorage(nativeFile("stats"));

const fail = (status: number, key: MsgKey) => new ApiError(status, tr(getLang(), msg(key)));

/** Runs a server function and turns its errors into what the app expects, in the app's language. */
async function call<T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
  try {
    const result = await fn();
    // The work can't be cancelled midway, but a caller that gave up must not get the result.
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    return result;
  } catch (e) {
    if (e instanceof HttpError) throw new ApiError(e.status, tr(getLang(), e.text), e.code);
    if (e instanceof ApiError || (e as Error).name === "AbortError") throw e;
    throw new ApiError(500, (e as Error).message || getT().player.serverDown);
  }
}

const tracks = (list: unknown[], limit = 500) => list.slice(0, limit).map(library.sanitizeTrack);

const SYSTEM: SystemInfo = {
  ytdlp: { path: "built-in", version: null, channel: "stable", latest: { stable: null, nightly: null }, updateAvailable: false },
  deno: "built-in",
  ffmpeg: null,
  canInstall: false,
  job: null,
};

export async function searchPodcasts(q: string, country: string, signal?: AbortSignal): Promise<Track[]> {
  const episodes = await call(() => appleEpisodes({ query: q, country }, nativeFetch), signal).catch(() => []);
  if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
  return episodes.length ? episodes : api.search(`${q} podcast episode`, "video", signal);
}
export const applePodcastShow = (show: string, country: string, signal?: AbortSignal) =>
  call(() => appleEpisodes({ show, country }, nativeFetch), signal);

export const api: SwaraApi = {
  search: (q, type, signal) =>
    call(async () => {
      if (!q.trim()) throw fail(400, "emptyQuery");
      return search(q.trim().slice(0, 200), type, getLang());
    }, signal),
  suggest: (q, signal) => call(() => suggestions(q.trim().slice(0, 100), getLang()).catch(() => []), signal),
  radio: (id) => call(() => radio(id)),
  genres: () => call(() => genres(getLang())),
  genre: (id, signal) =>
    call(async () => {
      if (!GENRE_ID.test(id)) throw fail(400, "invalidGenre");
      return genrePage(id, getLang());
    }, signal),
  genreArtists: (id, offset) => call(() => genreArtists(id, offset, getLang())),
  artist: (id, signal) =>
    call(async () => {
      if (!ARTIST_ID.test(id)) throw fail(400, "invalidArtist");
      return artistPage(id, getLang());
    }, signal),
  album: (id, signal) =>
    call(async () => {
      if (!ALBUM_ID.test(id)) throw fail(400, "invalidAlbum");
      return albumPage(id, getLang());
    }, signal),
  youtubePlaylist: (id, signal) =>
    call(async () => {
      if (!YT_PLAYLIST_ID.test(id)) throw fail(400, "invalidYtPlaylist");
      return youtubePlaylist(id, getLang());
    }, signal),
  searchAlbums: (q, signal) => call(() => searchAlbums(q.trim().slice(0, 200), getLang()), signal),
  searchArtists: (q, signal) => call(() => searchArtists(q.trim().slice(0, 200), getLang()), signal),
  videoFor: (t) => call(() => findVideoFor(t.id, t.title, t.artist, t.duration)),
  lyrics: (t, signal) =>
    call(() => lyricsFor({ id: t.id, title: t.title, artist: t.artist, album: t.album, duration: t.duration }), signal),
  loudness: (id) => call(() => loudnessOf(id)),
  prepare: (id, signal) =>
    call(async () => {
      if (!VIDEO_ID.test(id)) throw fail(400, "invalidVideoId");
      const r = await resolveAudio(id);
      return { id, title: r.title, duration: r.duration, hasSdVideo: false };
    }, signal),

  library: () => call(() => library.getLibrary()),
  addFavorite: (t) => call(async () => ({ favorites: await library.addFavorite(library.sanitizeTrack(t)) })),
  addFavorites: (list) => call(async () => ({ favorites: await library.addFavorites(tracks(list)) })),
  removeFavorite: (id) => call(async () => ({ favorites: await library.removeFavorite(id) })),
  recordListen: (listen) => call(() => recordListen(sanitizeListen(listen))),
  recap: (year, signal) => call(() => recap(year), signal),
  pushHistory: (t) => call(async () => ({ history: await library.pushHistory(library.sanitizeTrack(t)) })),
  createPlaylist: (name, list = []) => call(() => library.createPlaylist(name, tracks(list, 5000))),
  renamePlaylist: (id, name) => call(() => library.renamePlaylist(id, name)),
  deletePlaylist: (id) => call(() => library.deletePlaylist(id)),
  addToPlaylist: (id, t) => call(() => library.addToPlaylist(id, Array.isArray(t) ? tracks(t) : library.sanitizeTrack(t))),
  recoverPlaylistTracks: (id, entries) => call(() => library.recoverPlaylistTracks(id, tracks(entries))),
  removeFromPlaylist: (id, trackId) => call(() => library.removeFromPlaylist(id, trackId)),
  importLibrary: (backup, mode) =>
    call(async () => {
      const b = (backup ?? {}) as { format?: unknown; version?: unknown; library?: unknown };
      if (b.format !== "swara-backup" && b.format !== "musike-backup") throw fail(400, "notBackup");
      if (typeof b.version !== "number" || b.version > 1) throw fail(400, "newerBackup");
      return library.importLibrary(b.library, mode);
    }),

  system: async () => SYSTEM,
  updateYtdlp: async () => {
    throw new ApiError(400, "yt-dlp isn't used on this device.");
  },
};

/** On the phone, the media element plays YouTube's stream directly: resolved here, no proxy needed. */
export async function streamSource(id: string, kind?: "audio" | "video", _quality?: "sd" | "hd", failedUrl?: string): Promise<string> {
  const stream = kind === "video" ? await resolveVideo(id) : await resolveAudio(id, failedUrl);
  return stream.url;
}

export async function explainStreamError(url: string, error?: MediaError | null): Promise<{ message: string }> {
  forgetUrl(url);
  if (!navigator.onLine) return { message: getT().player.offline };
  if (error?.code === 2) return { message: "The connection to the audio stream was interrupted." };
  if (error?.code === 3) return { message: "The device couldn’t decode the audio stream." };
  const reason = error?.message?.trim();
  if (reason && reason.length <= 160 && !/https?:|[?&]\w+=/i.test(reason)) return { message: reason };
  return { message: getT().player.streamFailed };
}

/** Backups are shared through Android's share sheet (save to Files, Drive, send to the computer…). */
const playlistReader = registerPlugin<{
  read(options: { url: string; script: string; deep?: boolean }): Promise<PublicPlaylist>;
  openSignIn(options: { url: string }): Promise<void>;
  openBrowser(options: { url: string }): Promise<void>;
}>("SwaraPlaylistReader");
export const readPublicPlaylist = (url: string, deep = false, _onProgress?: (p: PlaylistScanProgress) => void) => playlistReader.read({ url, deep, script: providerSnapshotScript(deep) });
export const openAccountBrowser = (url: string) => Capacitor.getPlatform() === "ios"
  ? playlistReader.openSignIn({ url }) : playlistReader.openBrowser({ url });
export const openPlaylistBrowser = (url: string) => playlistReader.openBrowser({ url });

export async function shareText(title: string, text: string): Promise<boolean> {
  await Share.share({ title, text });
  return false;
}

export async function saveFile(name: string, text: string) {
  const { uri } = await Filesystem.writeFile({ path: name, data: text, directory: Directory.Cache, encoding: Encoding.UTF8 });
  await Share.share({ title: name, files: [uri] });
}

export const systemMedia = media;

export const capabilities = { video: true, engineSettings: false, retryOnError: true };
