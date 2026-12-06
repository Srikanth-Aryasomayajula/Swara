# Swara for Mac

Swara v1.2.5 runs on macOS 13 Ventura or later. Use the [Download page](https://srikanth-aryasomayajula.github.io/Swara/download.html) to choose the right disk image.

- If **Apple menu → About This Mac** shows an Apple chip, download the **Apple silicon** DMG.
- If it shows an Intel processor, download the **Intel** DMG.

Open the DMG, drag **Swara** into **Applications**, and launch it from there. The first launch may download the playback tools Swara uses. The same Swara account can sync your library from your other devices.

The builds use a local code signature and are not notarized by Apple. If macOS blocks a copy you downloaded from the official Swara release, see [Apple's instructions for opening a trusted app](https://support.apple.com/en-us/102445). No iPhone signing tool is needed for the Mac edition.

## Build from source

On a Mac with Node.js 22 and pnpm 10.14.0, install the locked dependencies with `pnpm install --frozen-lockfile`, then run `pnpm --filter swara-desktop dist:mac`. The two DMGs are written to `release/`. The GitHub Actions workflow **Build Swara for Mac** packages and checks both versions.
