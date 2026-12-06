# Install Swara 1.2.5 on iPhone

The iPhone download is an unsigned device IPA. Opening it directly in Files shows the app bundle inside. Keep the original file named `Swara-Setup-1.2.5-iOS.ipa` and select that file from your signing tool.

## Update with your paired siboot setup

1. Save the original IPA to iPhone Files.
2. Connect LocalDevVPN. Open your existing siboot setup in a-Shell mini.
3. Choose **Install → Custom IPA**, select the new IPA, and sign in with the Apple Account you used for Swara 1.2.1 if prompted. Keep a-Shell in front while it works.
4. Open Swara. If iOS asks you to trust the developer account, go to **Settings → General → VPN & Device Management** and follow the prompt. If needed, enable **Developer Mode** under **Settings → Privacy & Security**.
5. Check that your library is present. Start an online song and lock the phone to check playback.

Use the same account and signed app identifier for an in-place update. Export a backup from Swara Settings before you update. That gives you a copy of the library if iOS installs it separately or your signing setup changes.

## Refreshing a free Apple Account build

A free Apple Account's provisioning profile expires after seven days. The app can remain installed and stop launching until you refresh its signature. Connect LocalDevVPN and refresh Swara in siboot before the deadline. The `siboot refresh` command refreshes installed apps and can be called from a-Shell in an iPhone Shortcut.

- [Apple development account limits](https://developer.apple.com/help/account/basics/about-your-developer-account/)
- [siboot refresh instructions](https://github.com/FrizzleM/siboot/blob/main/ashell/README.md#refreshing-from-shortcuts)

Compare the original IPA against SHA256SUMS.txt before signing if you want to check its integrity. Signing changes the checksum.
