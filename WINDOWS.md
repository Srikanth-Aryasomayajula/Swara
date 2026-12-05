# Swara 1.1.1 for Windows

The 1x button in the player opens playback speeds from 0.25x to 5x. The selection applies to the current track and future tracks. At the two extremes, pitch can shift. Choose 1x for normal speed.

Swara has separate installer and portable editions for Windows x64. The installer uses a dedicated `%APPDATA%\Swara 1` profile. The portable EXE stores its library and tools in the adjacent `SwaraData` folder. Export a backup from an older Swara installation and select Merge when importing it in 1.1.1. First launch downloads playback helpers and verifies their release checksums.

## Search and playlists

Click the artwork in a search result for up to 30 seconds from the start of the track. A preview pauses any playing full track and preserves its queue and position. Click the rest of the search row to play the full track. On a playlist page, **Add songs** opens an in-place search and buttons for adding results. **Share playlist** offers three ways to send the list.

| Share option | What the recipient needs |
| --- | --- |
| Share track list | Any messaging or notes app. YouTube track links open in a browser. |
| Copy Swara link | Open the link in an installed Swara app or paste it under **Library → Import playlist → Swara share**. Some messaging apps render custom links as text. |
| Share playlist file | Send the file and import it under **Library → Import playlist → Swara share**. Windows saves the file to the chosen location. |

A shared link or file is a snapshot. Later changes stay in your library. Large playlists can be shared as files. There is no hosted viewer for Swara links in this release.

## Import a provider share link

Open **Library → Import playlist**, select the service, paste the link, and choose **Preview import**. The preview shows playable matches and songs that will be saved with their titles and artists for later search.

- YouTube and YouTube Music accept public or unlisted playlist links. Apple Podcasts accepts public show links.
- Every provider offers a share-link field. Windows opens known providers in an isolated browser and reads the titles and artists it can see. Providers can limit visibility by account, region, or page layout.
- Use the default-browser capture, a supported export, or pasted title and artist pairs when a page is inaccessible or incomplete. [Playlist import instructions](PLAYLIST%20IMPORT.md)

The Support link points to [the Swara support site](https://srikanth-aryasomayajula.github.io/Swara/Support/). To change it for future builds, edit `DONATE_URL` in `web/src/lib/donate.ts`. Discord uses your own Application ID when you set `SWARA_DISCORD_CLIENT_ID` before launch.

## Build from source

Use Node.js 22 or later, pnpm 10.14.0, and a Windows x64 build host.

```powershell
pnpm install --frozen-lockfile
pnpm typecheck
pnpm installer
```

The installer and portable build are collected into `release\`. The app payload is also available for testing in `desktop/out/win-unpacked`. The builds include the upstream MIT license from [Musike](https://github.com/Ernani1234/musike/releases/tag/v1.6.0).
