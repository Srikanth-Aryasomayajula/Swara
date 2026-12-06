import { parseHTML } from "linkedom";
import { publicPlaylistUrl, readProviderPage } from "../../web/src/lib/publicPlaylist.js";
import { HttpError } from "./types.js";

export async function loadProviderPlaylist(value: unknown, deep: boolean) {
  let url = typeof value === "string" && value.length < 3000 ? publicPlaylistUrl(value) : null;
  if (!url) throw new HttpError(400, "Use a supported public playlist share link.");
  const signal = AbortSignal.timeout(12000);
  for (let hop = 0; hop < 5; hop++) {
    // Limit this request to a signed-out, allowlisted HTTPS page and never follow a redirect automatically.
    const response: Response = await fetch(url, { signal, redirect: "manual", headers: {
      "Accept": "text/html,application/xhtml+xml", "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36",
    } });
    if (response.status >= 300 && response.status < 400) {
      const next: string | null = response.headers.get("location");
      await response.body?.cancel();
      url = next ? publicPlaylistUrl(new URL(next, url).href) : null;
      if (url) continue;
      break;
    }
    if (!response.ok || !response.body || !response.headers.get("content-type")?.includes("text/html")) {
      await response.body?.cancel();
      break;
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let html = "";
    let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 6_000_000) throw new HttpError(413, "This page is too large to read in the browser app. Try the installed app or a playlist export.");
        html += decoder.decode(value, { stream: true });
      }
    } finally { await reader.cancel(); }
    const { document } = parseHTML(html + decoder.decode());
    const playlist = readProviderPage(deep, document, url.hostname, url.searchParams.get("list") ?? "");
    if (playlist.entries.length) return playlist;
    break;
  }
  throw new HttpError(422, "This provider did not expose a readable public track list. Try the installed Swara app or import a CSV or TXT export.");
}
