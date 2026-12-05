/**
 * Messages the server sends to people (errors, update progress). They are kept as keys and translated when sent,
 * so each device gets its own language.
 *
 * The app speaks any language that has a file in web/src/i18n. Translating these server messages too is optional:
 * a language missing here (or a message missing in it) gets the English text. To add one, put its table in
 * CATALOG below, typed `Partial<Record<MsgKey, string>>`.
 */

/** A language's code, as the app sends it ("en", "pt-BR", "it"). */
export type Lang = string;
type Params = Record<string, string | number>;

const en = {
  podcastsUnavailable: "Apple Podcasts is temporarily unavailable.",
  invalidVideoId: "Invalid video ID.",
  emptyQuery: "Type something to search.",
  searchFailed: "Search is unavailable right now ({detail}). Try again in a moment.",
  missingTitle: "Give the song's title.",
  notBackup: "This file isn't a Swara backup.",
  newerBackup: "This backup was made by a newer version of Swara. Update the app to import it.",
  idMismatch: "The ID doesn't match.",
  tracksRequired: "Send a list of tracks.",
  invalidGenre: "Invalid genre.",
  invalidOffset: "Invalid position.",
  invalidArtist: "Invalid artist.",
  routeNotFound: "Route not found.",
  noFreePort: "No free port between {from} and {to}.",
  invalidTrack: "Invalid track.",
  invalidListen: "Invalid listening report.",
  playlistNotFound: "Playlist not found.",
  playlistNameRequired: "Give the playlist a name.",
    playlistNameTaken: "That playlist name already exists.",
  genresUnavailable: "Couldn't load the genres right now. Try again.",
  genreUnavailable: "Couldn't open this genre right now. Try again.",
  genreEmpty: "Nothing found for this genre.",
  artistUnavailable: "Couldn't open this artist right now. Try again.",
  artistNotFound: "Artist not found.",
  albumUnavailable: "Couldn't open this album right now. Try again.",
  albumNotFound: "Album not found.",
  invalidAlbum: "Invalid album.",
  invalidYtPlaylist: "Invalid YouTube playlist link.",
  ytPlaylistUnavailable: "Couldn't open this YouTube playlist. It may be private, or a mix made for one viewer.",
  ytPlaylistNotFound: "YouTube playlist not found.",
  ytPlaylistKind: "YouTube playlist",
  ytdlpMissing: "yt-dlp wasn't found on this computer. Open Settings in Swara to install it.",
  ytdlpTimeout: "yt-dlp took too long to answer.",
  ytdlpCantRun: "Couldn't run yt-dlp ({error}). Open Settings in Swara.",
  botCheck: "YouTube is asking this connection to prove it's not a bot. If you're on a VPN, turn it off and try again.",
  videoUnavailable: "This video isn't available on YouTube.",
  ageRestricted: "Age-restricted video. It needs cookies from a signed-in account.",
  ytdlpFailed: "yt-dlp failed.",
  ytdlpOutdated: "{detail} YouTube may have changed: update yt-dlp in Settings.",
  noAudio: "No audio format available for this video.",
  noSdVideo: "This video has no combined SD version. Use HD.",
  streamRefused: "YouTube refused the stream (HTTP {status}). Try updating yt-dlp in Settings.",
  noWinget: "yt-dlp wasn't found and winget isn't available. Install it manually: https://github.com/yt-dlp/yt-dlp",
  installingYtdlp: "Installing yt-dlp",
  updatingYtdlp: "Updating yt-dlp",
  directUpdateFailed: "Direct update failed, trying winget",
  downloadingTools: "Downloading yt-dlp and Deno from GitHub",
  alreadyLatest: "Already on the latest version ({version})",
  ytdlpReady: "yt-dlp {version} is ready to use",
  updateFailed: "Couldn't update yt-dlp.",
  toolMissing: "{tool} wasn't found on this computer.",
  downloadFailed: "Downloading {tool} failed (HTTP {status}).",
  toolVerification: "The download for {tool} could not be verified. Try again.",
  ffmpegPackage: "Unexpected FFmpeg package.",
};

export type MsgKey = keyof typeof en;

/** A message translated when it is sent: a key plus the values for its {placeholders}. */
export interface Msg {
  key: MsgKey;
  params?: Params;
}

/** Something to show a person: a message to translate, or text that needs none (tool output). */
export type Text = Msg | string;

export const msg = (key: MsgKey, params?: Params): Msg => ({ key, params });

export function tr(_lang: Lang, text: Text): string {
  if (typeof text === "string") return text;
  return en[text.key].replace(/\{(\w+)\}/g, (all, name: string) => String(text.params?.[name] ?? all));
}

/** A well-formed language code. Whether the server has its messages doesn't matter: see `tr`. */
export const isLang = (v: unknown): v is Lang => typeof v === "string" && /^[a-z]{2,3}(-[A-Z]{2})?$/.test(v);

/** The language a request asked for. The app always says; anything else (media elements, curl) gets English. */
export function langOf(_req: { headers: Record<string, string | string[] | undefined> }): Lang {
  return "en";
}

/** The code YouTube Music uses for its own words (genre names, artist bios). */
export const youtubeLang = (lang: Lang) => lang.split("-")[0]!;
