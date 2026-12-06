export interface PlaylistRecoverySource { url: string; expected?: number; exposed: number }

const key = (id: string) => "swara:playlist-recovery:" + id;

export function readRecoverySource(id: string): PlaylistRecoverySource | null {
  try {
    const value = JSON.parse(localStorage.getItem(key(id)) ?? "null") as PlaylistRecoverySource | null;
    return value && typeof value.url === "string" && Number.isFinite(value.exposed) ? value : null;
  } catch { return null; }
}

export function saveRecoverySource(id: string, value: PlaylistRecoverySource) {
  try { localStorage.setItem(key(id), JSON.stringify(value)); }
  catch { /* The imported tracks still belong to the playlist. */ }
}

export function trackLabel(track: { title: string; artist: string }) {
  const clean = (part: string) => part.trim().normalize("NFKC").toLowerCase().replace(/\s+/g, " ");
  return JSON.stringify([clean(track.title), clean(track.artist)]);
}
