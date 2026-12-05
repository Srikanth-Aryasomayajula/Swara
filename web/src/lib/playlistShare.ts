import type { Playlist, Track } from "./types";

export const SHARE_PROTOCOL = "swara://playlist/";
const FORMAT = "swara-playlist";
const MAX_LINK = 7600;

function validTrack(value: unknown): Track | null {
  if (!value || typeof value !== "object") return null;
  const { id, title, artist, duration, kind, audioUrl } = value as Track;
  if (typeof id !== "string" || typeof title !== "string" || !title.trim()) return null;
  const podcast = kind === "podcast";
  if (kind === "reference" && /^ref-[a-f\d-]{36}$/i.test(id)) {
    return { id, title: title.slice(0, 300), artist: typeof artist === "string" ? artist.slice(0, 300) : "",
      duration: 0, thumb: "", art: "", kind };
  }
  if (podcast ? !/^podcast-\d{1,20}$/.test(id) || !validAudio(audioUrl) : !/^[\w-]{11}$/.test(id)) return null;
  return { id, title: title.slice(0, 300), artist: typeof artist === "string" ? artist.slice(0, 300) : "",
    duration: Number.isFinite(duration) ? Math.max(0, Math.round(duration)) : 0,
    thumb: podcast ? "" : `https://i.ytimg.com/vi/${id}/mqdefault.jpg`,
    art: podcast ? "" : `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    kind: podcast ? "podcast" : kind === "video" ? "video" : "song", ...(podcast ? { audioUrl } : {}) };
}

function validAudio(value: unknown): boolean {
  if (typeof value !== "string" || value.length > 2000) return false;
  try {
    const u = new URL(value);
    return u.protocol === "https:" && !u.username && !u.password && !u.port &&
      /^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(u.hostname) && !/\.(?:localhost|local|internal)$/i.test(u.hostname);
  } catch {
    return false;
  }
}

export function playlistFile(playlist: Pick<Playlist, "name" | "tracks">) {
  return JSON.stringify({ format: FORMAT, version: 1, name: playlist.name, tracks: playlist.tracks }, null, 2);
}

export function parsePlaylistFile(text: string) {
  const data = JSON.parse(text) as { format?: string; version?: number; name?: string; tracks?: unknown[] };
  if (data?.format !== FORMAT || data.version !== 1 || typeof data.name !== "string" || !Array.isArray(data.tracks)) {
    throw new Error("Choose a Swara playlist file.");
  }
  const tracks = [...new Map(data.tracks.slice(0, 5000).map(validTrack)
    .filter((track): track is Track => track !== null).map((track) => [track.id, track])).values()];
  if (!tracks.length) throw new Error("There are no tracks in this playlist.");
  return { name: data.name.trim().slice(0, 300) || "Shared playlist", tracks };
}

export async function createShareLink(playlist: Pick<Playlist, "name" | "tracks">) {
  const tracks = playlist.tracks.map(({ id, title, artist, duration, kind, audioUrl }) => ({ id, title, artist, duration, kind, audioUrl }));
  const data = JSON.stringify({ format: FORMAT, version: 1, name: playlist.name, tracks });
  let bytes = new TextEncoder().encode(data);
  let encoding = "j";
  try {
    const stream = new Blob([data]).stream().pipeThrough(new CompressionStream("deflate-raw"));
    bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    encoding = "z";
  } catch { /* Older mobile WebViews can share an uncompressed link. */ }
  if (bytes.length > MAX_LINK) throw new Error("This playlist is too long for a link. Share its playlist file instead.");
  const payload = encoding + btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join("")).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const url = SHARE_PROTOCOL + payload;
  if (url.length > MAX_LINK) throw new Error("This playlist is too long for a link. Share its playlist file instead.");
  return url;
}

export async function readShareLink(text: string) {
  const url = text.trim();
  const payload = url.slice(SHARE_PROTOCOL.length);
  if (!url.startsWith(SHARE_PROTOCOL) || url.length > MAX_LINK || !/^[\w-]+$/.test(payload)) throw new Error("Use a Swara playlist link.");
  const [encoding] = payload;
  const bytes = Uint8Array.from(atob(payload.slice(1).replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
  if (encoding === "j") return parsePlaylistFile(new TextDecoder().decode(bytes));
  if (encoding !== "z") throw new Error("This link uses an unknown Swara playlist format.");
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const decoder = new TextDecoder();
  let length = 0;
  let json = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 2 * 1024 * 1024) throw new Error("The shared playlist is too large.");
      json += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel();
  }
  return parsePlaylistFile(json + decoder.decode());
}

export function playlistText(playlist: Pick<Playlist, "name" | "tracks">) {
  return [playlist.name, ...playlist.tracks.map((t, i) =>
    `${i + 1}. ${t.title}${t.artist ? " — " + t.artist : ""}${t.kind === "podcast" || t.kind === "reference" ? "" : "\nhttps://www.youtube.com/watch?v=" + t.id}`)].join("\n\n");
}
