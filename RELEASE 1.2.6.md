# Swara 1.2.6

## Profile and updates

- A completed profile opens in read-only mode. Choose **Edit Profile** to make changes, then **Save Profile** to lock the fields again.
- **About Swara**, beneath **Import from Spotify**, shows the installed version, maintainer, support link, and **Check for updates**.
- Swara checks the public website shortly after opening and every six hours while it is in use. It also checks on return if the interval has elapsed. The update prompt opens the downloads page for the appropriate package. Your platform’s installer handles installation.

## Playback and tools

- Desktop audio tries the faster stream resolver first and falls back to yt-dlp. Regular audio streams as it buffers. HD video can still take longer when separate video and audio streams have to be combined.
- Windows Setup, Windows Portable, and both Mac editions automatically fetch the latest published yt-dlp, Deno, and FFmpeg builds on the first launch of each Swara version. Swara verifies each download and shows setup progress. The tools live in Swara’s data folder and the first launch requires internet access.
- The Android and iPhone apps use their built-in stream resolver and playback components. The desktop toolchain ships no supported iPhone package and is not installed by either phone build.
- The iPhone IPA needs signing before installation. Mac packages require macOS 13 or later and use ad hoc signing.

[Downloads](https://srikanth-aryasomayajula.github.io/Swara/download.html)
