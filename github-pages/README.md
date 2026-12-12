# Swara on GitHub Pages

The public site's workflow publishes this folder. Open index.html for the landing page. Download, Support, and Privacy each have their own HTML and script. All pages share styles.css.

The accountService field in swara-service.json is for the maintainer. Leave it empty until the account Worker is deployed, then set it to the Worker HTTPS origin. Installed apps read it when signing in. Users only see the sign-in buttons.

Publish the release assets before updating the version in version.json and the links on download.html. Installed apps use version.json for update checks.

Update `iosVersion`, `iosBuild`, `iosDownload`, and `iosSHA256` together for each stable iPhone release. `iosBuild` increases with each release and lets a shortcut decide whether the installed build is already current. `iosDownload` is the public unsigned IPA, and `iosSHA256` is its SHA-256 checksum.
