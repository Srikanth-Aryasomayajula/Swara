import { HttpError, type Track } from "./types.js";

export function publicAudioUrl(value: unknown): string {
  if (typeof value !== "string" || value.length > 2000) return "";
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port ||
        !/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(url.hostname) ||
        /[.](?:localhost|local|internal)$/i.test(url.hostname)) return "";
    return url.href;
  } catch {
    return "";
  }
}

interface AppleEpisode {
  trackId?: number;
  trackName?: string;
  collectionName?: string;
  artistName?: string;
  episodeUrl?: string;
  trackTimeMillis?: number;
  artworkUrl60?: string;
  artworkUrl600?: string;
}

export async function appleEpisodes(input: { query?: string; show?: string; country?: string }, requestFetch: typeof fetch = fetch): Promise<Track[]> {
  const country = /^(us|in|de|gb|ca|au)$/.test(input.country ?? "") ? input.country! : "us";
  const request = new URL(input.show ? "https://itunes.apple.com/lookup" : "https://itunes.apple.com/search");
  request.searchParams.set("country", country);
  request.searchParams.set("entity", "podcastEpisode");
  request.searchParams.set("limit", input.show ? "50" : "25");
  if (input.show) request.searchParams.set("id", input.show);
  else {
    request.searchParams.set("media", "podcast");
    request.searchParams.set("term", input.query ?? "");
  }
  try {
    const response = await requestFetch(request, { signal: AbortSignal.timeout(12_000), redirect: "error", headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error("Apple catalog request failed");
    const { results = [] } = (await response.json()) as { results?: AppleEpisode[] };
    return results.flatMap((entry): Track[] => {
      const audioUrl = publicAudioUrl(entry.episodeUrl);
      if (!audioUrl || !entry.trackId || !entry.trackName) return [];
      return [{
        id: `podcast-${entry.trackId}`,
        kind: "podcast",
        title: entry.trackName,
        artist: entry.collectionName ?? entry.artistName ?? "",
        duration: Math.max(0, Math.round((entry.trackTimeMillis ?? 0) / 1000)),
        thumb: publicAudioUrl(entry.artworkUrl60),
        art: publicAudioUrl(entry.artworkUrl600 ?? entry.artworkUrl60),
        audioUrl,
      }];
    });
  } catch {
    throw new HttpError(502, { key: "podcastsUnavailable" });
  }
}
