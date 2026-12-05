# Swara 1.1.1 for Android and iPhone

The 1x button in the player opens playback speeds from 0.25x to 5x. The selection applies to the current track and future tracks. At the two extremes, pitch can shift. Choose 1x for normal speed.

Start a full track, then lock the phone or switch apps. A short search preview is for sampling while you browse. The native player integrates with media controls on Android and iPhone.

## Android

Open the APK from Downloads and allow installation from the app that opened it if Android prompts. The supplied APK is debug-signed for direct installation. Its package ID is `app.swara.player`. Android 7.0 or later is required by the app configuration, and a current Android System WebView is recommended.

Play a full track. Swara uses a media-playback foreground service, a native media session, and a partial wake lock while playing. Lock the phone and check play/pause and next from the system media controls. If the device stops playback shortly after locking, check device-specific battery restrictions for Swara.

For a reproducible local Android build, install JDK 21, the Android SDK 36 platform and build-tools, Node.js 22 or later, and pnpm 10.14.0. Set `ANDROID_HOME` and `JAVA_HOME`, then build from the source directory.

```powershell
pnpm install --frozen-lockfile
pnpm --filter @swara/mobile build
cd mobile/android
.\gradlew.bat assembleDebug
```

The resulting APK is `mobile/android/app/build/outputs/apk/debug/app-debug.apk` relative to the source root. Use your own release signing key for public distribution. Retain the same key across release updates.

## iPhone

To install the supplied IPA from Windows, follow [Install on iPhone](INSTALL%20ON%20IPHONE.md).

To build or run Swara from source, use a Mac with Xcode 26 or later for Capacitor 8. The Xcode target includes the `audio` background mode, a native AVPlayer with a playback audio session, and Now Playing and lock-screen controls. The bundle ID is `app.swara.player`. A physical iPhone test is still required.

1. Extract the iPhone source archive on the Mac. Install Node.js 22 or later and pnpm 10.14.0.
2. Run `pnpm install --frozen-lockfile`, then `pnpm --filter @swara/web build:native` from the source root.
3. In `mobile`, run `pnpm exec cap sync ios`, then `pnpm exec cap open ios`.
4. In Xcode, choose your Apple development team under Signing & Capabilities. Select your iPhone as the run destination and run the App scheme.
5. Play a full track, lock the iPhone for at least 60 seconds, and check lock-screen pause, resume, and next. Repeat with the app backgrounded and screen off. For distribution, archive and export using your signing team and chosen distribution method.

The source also provides `pnpm --filter @swara/mobile ipa` on macOS to produce an **unsigned** IPA for a signing workflow. An unsigned IPA cannot be installed directly. See [Apple’s media playback guide](https://developer.apple.com/documentation/avfoundation/configuring-your-app-for-media-playback) and [distribution overview](https://developer.apple.com/documentation/xcode/distributing-your-app-for-beta-testing-and-releases).
