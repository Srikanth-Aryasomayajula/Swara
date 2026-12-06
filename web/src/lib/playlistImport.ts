import { api, applePodcastShow } from "./api";
import { matchSong, parseCsv, scoreMatch, type SpotifySong } from "./spotify";
import type { Track } from "./types";

export const PROVIDERS = [
  "YouTube Music", "YouTube", "Swara share", "Spotify", "Amazon Music", "Apple Music", "Apple Podcasts",
  "JioSaavn", "Airtel / Wynk", "Gaana", "Hungama Music", "Deezer", "TIDAL", "Qobuz",
  "SoundCloud", "Pandora", "Audiomack", "Bandcamp", "Napster", "Other",
] as const;
export type Provider = (typeof PROVIDERS)[number];

const song = (title: string, artist = "", album = "", duration = 0): SpotifySong => ({
  title: title.trim(), artist: artist.trim(), album: album.trim(), duration,
});

function xmlSongs(text: string): SpotifySong[] {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  const key = (node: Element, name: string) =>
    Array.from(node.children).find((child) => child.tagName === "key" && child.textContent === name)?.nextElementSibling;
  const root = doc.querySelector("plist > dict");
  if (!root || doc.querySelector("parsererror")) throw new Error("Choose a valid Apple Music or iTunes XML playlist.");
  const tracks = new Map(Array.from(key(root, "Tracks")?.querySelectorAll(":scope > dict") ?? []).map((track) => [
    key(track, "Track ID")?.textContent,
    song(key(track, "Name")?.textContent ?? "", key(track, "Artist")?.textContent,
      key(track, "Album")?.textContent, Number(key(track, "Total Time")?.textContent ?? 0) / 1000),
  ]));
  const order = Array.from(key(root, "Playlists")?.querySelectorAll(":scope > dict") ?? []).flatMap(
    (playlist) => Array.from(key(playlist, "Playlist Items")?.children ?? []).map((item) => key(item, "Track ID")?.textContent),
  );
  return (order.length ? order.flatMap((id) => tracks.get(id) ?? []) : [...tracks.values()]).filter((track) => track.title);
}

export function readTrackList(text: string, filename = ""): SpotifySong[] {
  if (/\.xml$/i.test(filename) || /^\s*<\?xml/.test(text)) return xmlSongs(text);
  if (/\.(?:csv|tsv)$/i.test(filename) || /^(?:"?(?:title|track name|song|name|track)"?)[,;\t]/i.test(text.trimStart())) {
    const firstLine = text.split(/\r?\n/, 1)[0];
    const rows = firstLine.includes("\t") ? text.trim().split(/\r?\n/).map((line) => line.split("\t")) :
      firstLine.includes(";") && !firstLine.includes(",") ? text.trim().split(/\r?\n/).map((line) => line.split(";")) : parseCsv(text);
    const [head = [], ...data] = rows;
    const column = (...names: string[]) => head.findIndex((value) => names.includes(value.replace(/^\ufeff/, "").trim().toLowerCase()));
    const title = column("title", "track title", "track name", "song", "song name", "name", "track");
    const artist = column("artist", "artists", "artist name", "artist name(s)", "track artist");
    const album = column("album", "album name", "album title");
    if (title < 0) throw new Error("The file needs a Title, Track Name, or Song column.");
    return data.map((row) => song(row[title] ?? "", row[artist], row[album])).filter((track) => track.title);
  }
  return text.split(/\r?\n/).filter((line) => !/^\s*(#|https?:\/\/)/i.test(line)).map((line) => {
    const [title, ...artist] = line.split(/\s+[–—-]\s+/);
    return song(title, artist.join(" - "));
  }).filter((track) => track.title);
}

export async function playlistFromLink(value: string, provider: Provider, signal: AbortSignal) {
  const url = new URL(value.trim());
  if (url.protocol !== "https:" || url.username || url.password) throw new Error("Use a public HTTPS share link.");
  if (provider === "Apple Podcasts") {
    const show = url.hostname === "podcasts.apple.com" && url.pathname.match(/\/id(\d{1,20})\/?$/)?.[1];
    if (!show) throw new Error("Use a public Apple Podcasts show link.");
    const country = url.pathname.split("/")[1];
    let tracks = await applePodcastShow(show, country, signal);
    const episode = url.searchParams.get("i");
    if (episode) tracks = tracks.filter((track) => track.id === `podcast-${episode}`);
    return { name: tracks[0]?.artist || "Apple Podcasts", tracks };
  }
  const id = /^(?:(?:www|music|m)\.)?youtube\.com$|^youtu\.be$/.test(url.hostname) && url.searchParams.get("list");
  if (!id || !/^[\w-]{12,64}$/.test(id) || id.startsWith("RD")) throw new Error("Use a public or unlisted YouTube playlist link.");
  const playlist = await api.youtubePlaylist(id, signal, provider === "YouTube" ? "youtube" : undefined);
  return { name: playlist.title, tracks: playlist.tracks };
}

type ImportEntry = SpotifySong & { videoId?: string };

export async function matchTrackList(entries: ImportEntry[], signal: AbortSignal, progress: (count: number) => void, retainUnmatched = false, parallelism = 1) {
  const tracks = new Map<string, Track>();
  const missing: string[] = [];
  let checked = 0;
  let failures = 0;
  async function match(entry: ImportEntry): Promise<Track | null> {
    signal.throwIfAborted();
    if (entry.videoId && /^[\w-]{11}$/.test(entry.videoId)) {
      const id = entry.videoId;
      progress(++checked);
      return { id, title: entry.title, artist: entry.artist, duration: entry.duration, kind: "video",
        thumb: "https://i.ytimg.com/vi/" + id + "/mqdefault.jpg", art: "https://i.ytimg.com/vi/" + id + "/hqdefault.jpg" };
    }
    const lookupSignal = parallelism > 1 ? AbortSignal.any([signal, AbortSignal.timeout(18000)]) : signal;
    let track: Track | null = null;
    try {
      track = await matchSong(entry, lookupSignal);
      if (!track && retainUnmatched) {
        const videos = await api.search([entry.title, entry.artist].filter(Boolean).join(" "), "video", lookupSignal);
        track = videos.map(candidate => ({ candidate, score: scoreMatch(candidate, entry) }))
          .filter(match => match.score >= (entry.artist ? 5 : 3.5)).sort((a, b) => b.score - a.score)[0]?.candidate ?? null;
      }
    } catch {
      signal.throwIfAborted();
      failures++;
    }
    signal.throwIfAborted();
    progress(++checked);
    return track;
  }

  for (let offset = 0; offset < entries.length; offset += parallelism) {
    const batch = entries.slice(offset, offset + parallelism);
    const matched = await Promise.all(batch.map(match));
    for (const [index, entry] of batch.entries()) {
      const track = matched[index];
      if (track) tracks.set(track.id, retainUnmatched ? { ...track, title: entry.title, artist: entry.artist || track.artist,
        album: entry.album || track.album } : track);
      else {
        missing.push([entry.title, entry.artist].filter(Boolean).join(" — "));
        if (retainUnmatched) {
          const id = "ref-" + crypto.randomUUID();
          tracks.set(id, { ...entry, id, thumb: "", art: "", kind: "reference" });
        }
      }
    }
  }
  if (!retainUnmatched && entries.length && failures === entries.length) throw new Error("YouTube Music could not be reached. Try again later.");
  return { tracks: [...tracks.values()], missing };
}
