# Swara 1.2.1

Maintainer: Venkata Srikanth Aryasomayajula. See LICENSE for upstream credits.

## Updating

- Windows: use the installer or portable package. Export a backup from Settings before switching between them.
- Android: open the APK. The personal build keeps the same signing identity as v1.2.0.
- iPhone: keep the previous Swara installed. Use **Install → Custom IPA** in siboot with the same signing team. See INSTALL ON IPHONE.md.

## Changes

- Settings shows **Continue with Google** and **Sign in with email**. The browser handles sign-in and returns the session to the app. A new email account needs address verification. Guests can keep using the app.
- If a playlist import fails, choose **Extract the songs manually**. No command, bookmark, or per-song entry is needed. See PLAYLIST IMPORT.md for provider limits.
- Now Playing effects can show over a video as well as over cover art. Reduced motion preferences still apply.
- Mobile Now Playing shows a heart and an equally sized dislike button. Library has matching Import and New buttons.

## Account service owner setup

Firebase Authentication handles identity in the style of GymTracker. Cloudflare D1 holds Swara profiles, playlists, favorites, ratings, history, and synced settings. Use a separate Firebase project so Swara does not modify GymTracker's accounts or data.

1. In your chosen Firebase account, create a Swara project. Enable Email/Password and Google under Authentication → Sign-in method. Register a Web app to get the Firebase web config.
2. In your chosen Cloudflare account, create a dedicated Swara D1 database. In cloudflare/wrangler.toml set database_name and database_id. Put the Firebase web config JSON in FIREBASE_WEB_CONFIG. This web config is public. Do not copy any service-account key into the repository.
3. Run npx wrangler@4 d1 migrations apply DB --remote from cloudflare, then npx wrangler@4 deploy. This also deploys the browser sign-in pages.
4. Add the Worker hostname to Firebase Authentication → Settings → Authorized domains. Leave authDomain set to the Firebase Web app's sign-in handler domain.
5. Set accountService in github-pages/swara-service.json to the deployed Worker HTTPS origin, then publish Pages. New and installed builds discover the service from that file. No user has to enter a service URL.
6. Verify Google sign-in, email verification, password reset and sync from two devices before public use. If a standalone deployment uses a different app site, add that origin to APP_ORIGINS in wrangler.toml.

Swara validates Firebase ID tokens before connecting a device. The device sign-in ticket expires after ten minutes and requires the original app's separate secret to claim. Passwords are handled by Firebase. Cloudflare stores only the app session token hash. Signing out leaves the device library in place. Delete cloud data removes the Swara cloud profile and sync snapshots. It does not remove a Google account or the email sign-in identity.

## Repository

- Source, Pages, Issues, and releases: https://github.com/Srikanth-Aryasomayajula/Swara
- GitHub Pages: https://srikanth-aryasomayajula.github.io/Swara/
- Earlier project site: https://github.com/the-thought-genie/Swara
- The previous private iPhone build repository contains old Actions artifacts. New iPhone builds run from this repository.

## Build locally

Use Node 22 or newer and pnpm 10.14.0. Install locked dependencies with pnpm install --frozen-lockfile.
- Windows: pnpm installer
- Android: pnpm --filter @swara/mobile apk
- iPhone with Xcode 26: pnpm --filter @swara/mobile ipa. On Windows, dispatch the Build Swara for iPhone workflow.
