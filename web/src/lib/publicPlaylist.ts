export const PUBLIC_PLAYLIST_HOSTS = [
  "music.amazon.com", "music.amazon.in", "music.amazon.de", "music.amazon.co.uk", "music.amazon.ca",
  "music.amazon.fr", "music.amazon.it", "music.amazon.es", "music.amazon.co.jp", "music.amazon.com.au",
  "music.amazon.com.br", "music.amazon.com.mx",
  "open.spotify.com", "music.apple.com",
  "podcasts.apple.com", "spotify.link", "youtube.com", "www.youtube.com", "music.youtube.com", "youtu.be",
  "www.jiosaavn.com", "jiosaavn.com", "www.saavn.com", "saavn.com", "jiosaavn.app.link",
  "wynk.in", "www.wynk.in", "gaana.com", "www.gaana.com", "gaana.page.link",
  "hungama.com", "www.hungama.com", "deezer.com", "www.deezer.com", "link.deezer.com", "deezer.page.link",
  "tidal.com", "www.tidal.com", "listen.tidal.com", "qobuz.com", "www.qobuz.com", "play.qobuz.com", "open.qobuz.com",
  "soundcloud.com", "www.soundcloud.com", "on.soundcloud.com", "m.soundcloud.com",
  "pandora.com", "www.pandora.com", "audiomack.com", "www.audiomack.com", "audiomack.page.link",
  "napster.com", "www.napster.com", "app.napster.com", "play.napster.com", "bandcamp.com",
] as const;

export interface PlaylistScanProgress { found: number; expected?: number; secondsRemaining: number }
export interface PublicPlaylist {
  name: string;
  entries: { title: string; artist: string; album: string; duration: number; videoId?: string }[];
  expected?: number;
}

export function playlistShareUrl(value: string): URL | null {
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" && !url.port && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

export function isYouTubeMix(url: URL) {
  return /^(?:(?:www|music)\.)?youtube\.com$|^youtu\.be$/.test(url.hostname) &&
    /^RD[\w-]{2,62}$/.test(url.searchParams.get("list") ?? "");
}

export function publicPlaylistUrl(value: string): URL | null {
  const url = playlistShareUrl(value);
  if (!url || (!PUBLIC_PLAYLIST_HOSTS.some(host => host === url.hostname) && !/^[a-z\d-]+\.bandcamp\.com$/.test(url.hostname))) return null;
  if (isYouTubeMix(url)) {
    const list = url.searchParams.get("list")!;
    const seed = (url.hostname === "youtu.be" ? url.pathname.slice(1) : url.searchParams.get("v")) ??
      /^RD(?:AMVM)?([\w-]{11})$/.exec(list)?.[1];
    if (seed && /^[\w-]{11}$/.test(seed)) {
      const watch = new URL("https://www.youtube.com/watch");
      watch.search = new URLSearchParams({ v: seed, list, start_radio: "1" }).toString();
      return watch;
    }
  }
  if (url.hostname === "youtube.com") url.hostname = "www.youtube.com";
  if (url.hostname.startsWith("music.amazon.") && !/^\/(?:user-playlists|playlists)\/[a-z\d-]{8,100}\/?$/i.test(url.pathname)) return null;
  if (url.hostname === "open.spotify.com") {
    const match = url.pathname.match(/^\/(?:intl-[a-z-]+\/|embed\/)?playlist\/([a-z0-9]{22})\/?$/i);
    if (match) return new URL(`https://open.spotify.com/embed/playlist/${match[1]}`);
  }
  return url;
}

/** Runs in a signed-out provider page. Reads only visible track metadata and embedded public schema data. */
export function readProviderPage(deep = false, document = globalThis.document, hostname = globalThis.location?.hostname ?? "",
  mixId = document === globalThis.document ? new URLSearchParams(globalThis.location?.search).get("list") ?? "" : "",
): PublicPlaylist {
  const clean = (value: string | null | undefined) => (value ?? "").trim().replace(/\s+/g, " ").slice(0, 300);
  if (/(^|\.)youtube\.com$/.test(hostname) && /^RD[\w-]{2,62}$/.test(mixId)) {
    // Mixes render in the queue next to the watch video. Never use unrelated recommendations.
    type YouTubeText = { simpleText?: string; runs?: { text?: string }[] } | string;
    type Item = { videoId?: string; title?: YouTubeText; shortBylineText?: YouTubeText; longBylineText?: YouTubeText; lengthText?: YouTubeText };
    type Panel = { playlistId?: string; title?: YouTubeText; contents?: { playlistPanelVideoRenderer?: Item }[] };
    type WatchData = { contents?: { twoColumnWatchNextResults?: { playlist?: { playlist?: Panel } } } };
    const asText = (value?: YouTubeText) => clean(typeof value === "string" ? value : value?.simpleText ?? value?.runs?.map(run => run.text ?? "").join(""));
    const tracks = new Map<string, PublicPlaylist["entries"][number]>();
    const addVideo = (id: string, title: string, artist: string, length: string) => {
      if (!/^[\w-]{11}$/.test(id) || !title) return;
      const duration = /^\d{1,3}:\d{2}(?::\d{2})?$/.test(length)
        ? length.split(":").reduce((seconds, digit) => 60 * seconds + Number(digit), 0) : 0;
      const existing = tracks.get(id);
      tracks.set(id, { videoId: id, title, artist: artist || existing?.artist || "", album: "", duration: duration || existing?.duration || 0 });
    };
    let data = document === globalThis.document ? (globalThis as { ytInitialData?: WatchData }).ytInitialData : undefined;
    if (!data) {
      for (const script of document.querySelectorAll("script:not([src])")) {
        const embedded = script.textContent?.trim().match(/^var ytInitialData\s*=\s*(\{[\s\S]*\});?\s*$/);
        if (!embedded || embedded[1].length > 8_000_000) continue;
        try { data = JSON.parse(embedded[1]) as WatchData; break; } catch { /* Wait for the loaded queue. */ }
      }
    }
    const panel = data?.contents?.twoColumnWatchNextResults?.playlist?.playlist;
    if (panel && (!panel.playlistId || panel.playlistId === mixId)) {
      for (const row of panel.contents ?? []) {
        const entry = row.playlistPanelVideoRenderer;
        if (entry?.videoId) addVideo(entry.videoId, asText(entry.title), asText(entry.shortBylineText ?? entry.longBylineText), asText(entry.lengthText));
      }
    }
    const queue = document.querySelector("ytd-playlist-panel-renderer");
    for (const row of queue?.querySelectorAll('ytd-playlist-panel-video-renderer') ?? []) {
      const link = row.querySelector<HTMLAnchorElement>('a[href*="/watch?"]');
      const href = link?.getAttribute("href");
      if (!href) continue;
      const video = new URL(href, "https://www.youtube.com");
      if (video.searchParams.get("list") !== mixId) continue;
      const title = row.querySelector("#video-title");
      const byline = row.querySelector("#byline, #channel-name, ytd-channel-name");
      addVideo(video.searchParams.get("v") ?? "", clean(title?.getAttribute("title") || title?.textContent),
        clean(byline?.textContent), clean(row.querySelector("ytd-thumbnail-overlay-time-status-renderer")?.textContent));
    }
    const heading = asText(panel?.title) || clean(queue?.querySelector("#title, #title-container yt-formatted-string")?.textContent);
    return { name: heading || "YouTube Mix", entries: [...tracks.values()] };
  }
  const meta = document.querySelector<HTMLMetaElement>('meta[property="og:title"]')?.content;
  const pageName = document.querySelector("main h1, h1, music-detail-header, [data-testid='playlist-title']")?.textContent?.trim();
  let name = pageName || (meta || document.title).trim()
    .replace(/\s+Playlist on Amazon (?:Prime )?Music.*$/i, "")
    .replace(/\s+[|–-]\s+(?:(?:Community Playlist on )?Amazon (?:Prime )?Music|Apple Music|Spotify|JioSaavn|Gaana|Wynk Music|Deezer|TIDAL|Qobuz|SoundCloud|Pandora|Audiomack|Napster|Bandcamp|YouTube Music|YouTube)\s*$/i, "");
  if (hostname.startsWith("music.amazon.")) name = name.replace(/\s+Playlist on Amazon (?:Prime )?Music.*$/i, "");
  const entries = new Map<string, PublicPlaylist["entries"][number]>();
  const add = (title: unknown, artist: unknown, album: unknown = "", duration = 0) => {
    if (typeof title !== "string") return;
    const track = { title: clean(title), artist: clean(typeof artist === "string" ? artist : ""), album: clean(typeof album === "string" ? album : ""), duration };
    if (track.title && track.artist && track.title !== track.artist) {
      const key = `${track.title.toLowerCase()}|${track.artist.toLowerCase()}`;
      if (!entries.has(key) || track.duration) entries.set(key, track);
    }
  };
  if (/(^|\.)(?:jiosaavn|saavn)\.com$/.test(hostname)) {
    for (const row of document.querySelectorAll(".o-snippet__item .o-flag__body")) {
      const title = row.querySelector('a[href^="/song/"]');
      const artists = [...row.querySelectorAll('a[href^="/artist/"]')].map(artist => clean(artist.textContent));
      add(title?.textContent, artists.join(", "), row.querySelector('a[href^="/album/"]')?.textContent);
    }
    if (entries.size && !deep) return { name: name || "Imported playlist", entries: [...entries.values()] };
  }
  const person = (value: unknown): string => {
    if (Array.isArray(value)) return value.map(person).filter(Boolean).join(", ");
    if (typeof value === "string") return value;
    return value && typeof value === "object" && "name" in value && typeof value.name === "string" ? value.name : "";
  };
  const walk = (value: unknown, level = 0) => {
    if (level > 30 || !value || typeof value !== "object" || entries.size >= 1000) return;
    if (Array.isArray(value)) { value.forEach(item => walk(item, level + 1)); return; }
    const node = value as Record<string, unknown>;
    const type = [node["@type"]].flat();
    if ((type.includes("MusicPlaylist") || type.includes("MusicAlbum")) && typeof node.name === "string") name = node.name.trim();
    if (type.includes("MusicRecording") || type.includes("PodcastEpisode") || node.__typename === "Track" || node.type === "track" || node.type === "song") {
      add(node.name ?? node.title, person(node.byArtist ?? node.artists ?? node.artist ?? node.primaryArtists ?? node.author ?? node.partOfSeries ?? node.subtitle), person(node.inAlbum ?? node.album));
    }
    Object.values(node).forEach(item => walk(item, level + 1));
  };
  for (const script of document.querySelectorAll('script[type="application/ld+json"], script#__NEXT_DATA__, script#serialized-server-data')) {
    if (!script.textContent || script.textContent.length > 10_000_000) continue;
    try { walk(JSON.parse(script.textContent)); } catch {}
  }
  const trackRows = document.querySelectorAll('music-image-row, ytmusic-responsive-list-item-renderer, ytd-playlist-video-renderer, [data-testid="tracklist-row"], [class*="PlaylistTrackEdgeListItem"], [data-testid*="playlist-track"], [data-testid="song-list-row"], [data-testid="track-row"], [class*="songs-list-row"], .song-list-item, .track-list-item, .track_row_view, .trackItem, .systemPlaylistTrackList__item, [itemprop="track"], [role="row"]');
  for (const row of trackRows) {
    if (entries.size >= 1000) break;
    const cell = (selector: string) => (row.querySelector(selector)?.textContent ?? row.shadowRoot?.querySelector(selector)?.textContent ?? "").trim();
    const title = row.getAttribute("primary-text") ?? row.getAttribute("primarytext") ??
      cell('[data-testid*="track-title"], [class*="song-name"], [class*="trackTitle"], [class*="track-title"], [itemprop="name"], #video-title, .title, a[href*="/track/"], a[href*="/tracks/"], a[href*="/song/"]');
    const artist = row.getAttribute("secondary-text") ?? row.getAttribute("secondarytext") ??
      cell('[data-testid*="track-artist"], [class*="artist-name"], [class*="artistName"], [itemprop="byArtist"], ytd-channel-name, .artist, .secondary-flex-columns a, a[href*="/artist/"], a[href*="/artists/"]');
    add(title, artist);
  }
  for (const link of document.querySelectorAll('main a[href*="/song/"], main a[href*="/track"], main a[href*="/tracks/"]')) {
    for (let row = link.parentElement, depth = 0; row && depth < 4; row = row.parentElement, depth++) {
      if (row.querySelectorAll('a[href*="/song/"], a[href*="/track/"], a[href*="/tracks/"]').length > 2) break;
      const artists = [...row.querySelectorAll('a[href*="/artist/"], a[href*="/artists/"], a[href*="/artistid/"]')];
      if (!artists.length) continue;
      add(link.textContent, [...new Set(artists.map(artist => clean(artist.textContent)))].join(", "));
      break;
    }
  }
  if (hostname.startsWith("music.amazon.")) {
    const lines = document.body?.innerText.split(/\r?\n/).map(line => line.trim()).filter(Boolean) ?? [];
    for (let i = 0; i + 4 < lines.length && entries.size < 1000; i++) {
      if (!/^\d{1,4}$/.test(lines[i])) continue;
      const end = [i + 3, i + 4].find(j => /^\d{1,3}:\d{2}(?::\d{2})?$/.test(lines[j]));
      if (end === undefined) continue;
      const duration = lines[end].split(":").reduce((seconds, part) => seconds * 60 + Number(part), 0);
      add(lines[i + 1], lines[i + 2], end === i + 4 ? lines[i + 3] : "", duration);
      i = end;
    }
    if (!entries.size) {
      // Compact Amazon rows put the title and artist on separate lines, with no row number or duration.
      for (const title of document.querySelectorAll('div[aria-label][tabindex="-1"]')) {
        const titleLine = title.parentElement;
        const details = titleLine?.parentElement;
        const artist = titleLine?.nextElementSibling;
        if (!artist || !details?.parentElement?.querySelector('[data-testid="ListItemImage"]')) continue;
        add(title.getAttribute("aria-label") || title.textContent,
          artist.getAttribute("aria-label") || artist.textContent);
      }
    }
  }
  if (deep) {
    // Look beyond provider-specific field names in the loaded document and its open shadow roots.
    const roots: (Document | ShadowRoot)[] = [document];
    let scanned = 0;
    for (const root of roots) {
      for (const el of root.querySelectorAll("*")) {
        if (++scanned > 18000) break;
        if (el.shadowRoot && roots.length < 180) roots.push(el.shadowRoot);
      }
    }
    const song = 'a[href*="/song/"],a[href*="/track/"],a[href*="/tracks/"],a[href*="/watch?"],a[href*="?i="]';
    const artist = 'a[href*="/artist/"],a[href*="/artists/"],a[href*="/channel/"],[itemprop="byArtist"],[data-testid*="artist"]';
    for (const root of roots) {
      for (const link of root.querySelectorAll(song)) {
        const title = clean(link.textContent || link.getAttribute("aria-label") || link.getAttribute("title"));
        for (let row = link.parentElement, depth = 0; row && depth < 5; row = row.parentElement, depth++) {
          const links = [...row.querySelectorAll(song)];
          if (new Set(links.map(a => a.getAttribute("href"))).size > 1) break;
          const names = [...new Set([...row.querySelectorAll(artist)].map(a => clean(a.textContent)).filter(Boolean))];
          if (names.length) { add(title, names.join(", ")); break; }
        }
      }
      for (const row of root.querySelectorAll("tr,[role='row'],[role='listitem'],[data-track-id]")) {
        const cells = [...row.querySelectorAll(":scope > td,:scope > [role='cell'],:scope > [role='gridcell'],:scope > div")];
        if (cells.length < 3 || cells.length > 10) continue;
        const values = cells.map(cell => clean(cell.textContent)).filter(value => value && !/^\d+$/.test(value));
        const durationIndex = values.findIndex(value => /^\d{1,3}:\d{2}(?::\d{2})?$/.test(value));
        if (durationIndex < 2) continue;
        const title = clean(row.querySelector(song)?.textContent) || values[0];
        const performer = clean(row.querySelector(artist)?.textContent) || values[1];
        const seconds = values[durationIndex].split(":").reduce((total, digit) => total * 60 + Number(digit), 0);
        add(title, performer, "", seconds);
      }
    }
  }
  const count = document.body?.innerText?.match(/(?:^|\n)([\d,]+)\s+(?:songs|tracks)\s*$/im);
  return { name: name || "Imported playlist", entries: [...entries.values()],
    ...(count ? { expected: Number(count[1].replace(/,/g, "")) } : {}) };
}

/** Evaluated inside the isolated provider reader. */
export function readProviderSnapshot(read: () => PublicPlaylist, scrollPage: boolean, deep = false) {
  const playlist = read();
  if (!scrollPage || (!deep && !playlist.entries.length)) return { ...playlist, advanced: false };
  if (playlist.expected && playlist.entries.length >= playlist.expected) return { ...playlist, advanced: false };
  if (deep) {
    // Expand only controls explicitly labeled for more tracks.
    const more = [...document.querySelectorAll<HTMLButtonElement>("button")].find(button =>
      !button.disabled && !button.hidden && button.getClientRects().length > 0 &&
      /^(?:load|show|view|see) more (?:tracks|songs|episodes)$/i.test((button.getAttribute("aria-label") || button.textContent || "").trim()));
    if (more && !more.dataset.swaraExpanded) {
      more.dataset.swaraExpanded = "true";
      more.click();
      return { ...playlist, advanced: true };
    }
  }
  const markers = document.querySelectorAll('ytd-playlist-panel-video-renderer, music-image-row, [data-testid="tracklist-row"], [data-testid="song-list-row"], [role="row"], [data-testid="ListItemImage"], a[href*="/song/"], a[href*="/track/"], .track_row_view');
  let scroller: Element | null = null;
  for (const marker of markers) {
    let node = marker.parentElement;
    while (node && !(node.scrollHeight - node.clientHeight > 8 && /(auto|scroll)/.test(getComputedStyle(node).overflowY))) node = node.parentElement;
    if (node) {
      scroller = node;
      break;
    }
  }
  if (deep && !scroller) {
    const pool = [...document.querySelectorAll("main, [role='main'], main *, [role='main'] *")];
    scroller = pool.find(node => node.clientHeight >= 180 && node.scrollHeight - node.clientHeight > 8 &&
      /(auto|scroll)/.test(getComputedStyle(node).overflowY)) ?? null;
  }
  scroller ??= document.scrollingElement;
  if (!scroller?.clientHeight) return { ...playlist, advanced: false };
  // Give virtual rows time to render before moving the viewport again.
  const node = scroller as Element & { swaraPlaylistScan?: { signature: string; waiting: number } };
  const signature = JSON.stringify([playlist.entries[0]?.title, playlist.entries[playlist.entries.length - 1]?.title, playlist.entries.length]);
  const previous = node.swaraPlaylistScan;
  if (previous?.signature === signature && previous.waiting < 2) {
    previous.waiting++;
    return { ...playlist, advanced: true };
  }
  delete node.swaraPlaylistScan;
  const before = scroller.scrollTop;
  scroller.scrollTop = Math.min(scroller.scrollHeight - scroller.clientHeight, before + Math.max(1, Math.floor(scroller.clientHeight * 0.65)));
  const advanced = scroller.scrollTop > before;
  if (advanced) {
    node.swaraPlaylistScan = { signature, waiting: 0 };
    scroller.dispatchEvent(new Event("scroll"));
  }
  return { ...playlist, advanced };
}

export function providerSnapshotScript(deep = false) {
  return `(${readProviderSnapshot.toString()})(() => (${readProviderPage.toString()})(${deep}), true, ${deep})`;
}

