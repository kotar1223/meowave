# Android APK

## CI

`Android Build` runs for application/build changes on `main` and
`astra/meowave-fixes`. The output is a **GitHub Actions artifact**, not a
public release. It contains an arm64-v8a release APK, `SHA256SUMS`,
`manifest.txt` with the commit and package, and `signature.txt` from
`apksigner verify --verbose --print-certs`.

| Build | Package | Signing |
| --- | --- | --- |
| Meowave Preview | `app.meowave.preview` | Temporary test certificate for one build |
| Meowave | `app.meowave.desktop` | Persistent repository signing key on main |

The working branch always builds Preview. It installs alongside regular
Meowave and has separate settings, sign-in and local files. Preview builds
signed with different keys **cannot update one another**. Keep the existing
installation and back up any data you need before considering removal.
A manually requested distributable build fails unless main has a configured
persistent keystore. Never commit keystores, passwords or service tokens.

After extracting the artifact, check the hash and certificate with
`sha256sum -c SHA256SUMS` and `apksigner verify --verbose --print-certs FILE.apk`.
They should match the same Actions run. The workflow also checks package
identity, ABI and 16 KiB ZIP alignment. A successful build is not a device test.

## Local build

Install a JDK (CI uses 17), the Android SDK, platform and build tools (35+
for 16 KiB zipalign), NDK and stable Rust. Set `ANDROID_HOME`, `JAVA_HOME`
and `NDK_HOME`. In a clean checkout:

```sh
npm ci
rustup target add aarch64-linux-android
npm run web:build
npx tauri android init --ci
node scripts/android-configure.mjs release
npx tauri android build --apk --target aarch64 --ci
```

This last command builds unsigned output. For local signing with an existing
private keystore see `scripts/android-build.sh`. The generated project is
ignored by Git. The release overlay disables Android backups for app data and
permits HTTP only for Tauri's virtual asset host and the local audio proxy.
The Preview identifier is chosen before project generation in CI only. The release configurator also patches the pristine generated
`MainActivity.kt` to draw a dark, status-inset-only protection strip and
use light status symbols even when the OS and app themes differ. The native
strip is a drawable overlay, not an interactive view; it does not change the
app's layout, custom theme or navigation bar. Existing custom Activities are
not overwritten. For manual debug builds run `node scripts/android-system-chrome.mjs`
after `tauri android init` (the package scripts do this automatically).


## Phone behavior to verify on a device

- Swipe up on the home screen to open Collections. Swipe down on its
  handle to close. The original Wave and the shelf tabs remain in place.
- Pick a source and format in the download dialog. Android keeps offline
  files in the app's private Downloads directory, not the public Download
  folder. No desktop FFmpeg sidecar is included: original files only.
  Files opened in the HTML picker are available for the current session.
- Use Settings → Accounts → Spotify with your own registered client.
  See [provider setup and restrictions](PROVIDERS.md). Finish in the
  system browser on the same phone, then return to the app. A fully killed
  Android process cannot resume an in-progress authorization.
- Check portrait and landscape, safe areas, font selection, reduced motion,
  background/foreground transitions and actual audio output. Browser tests
  simulate the bridge; they do not prove a specific Android WebView works.
