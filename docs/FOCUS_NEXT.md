# Focus Next: development preview

`focus-next` is a development branch. It does not replace `main`, the release channel, or your installed Meowave app. Back up your settings and local media before testing.

## What changed

- Four primary destinations (Wave, Search, Media, More), an additional now-playing/queue panel on wide desktops, and touch-friendly mobile library and player controls.
- Focus uses black, white and neutral gray for its fresh default appearance. Existing explicitly saved theme, accent, wallpaper and player-background preferences still take precedence. In Appearance, the new Impulse is the default Wave visualization; choose the classic Wave or Aura to use the previous background physics, or turn the background off.
- Wave appearance is independent of the global accent: white, accent or available artwork colors and an adjustable glow. Playback response follows the existing local audio analyzer, not a simulated beat. Motion stops when hidden, reduced, or disabled. Missing, inaccessible or single-hue artwork falls back to white; it is not downloaded by the palette feature. The original native path importer and HTML/Android file picker in this preview derive metadata from filenames; they do not yet extract embedded MP3/FLAC cover tags. Artwork color mode uses a cover already provided to the player. A newly picked audio file without a cover displays the white fallback.
- Meowave Wave is an app-owned, local-first recommender. It creates a finite queue from eligible local files, ranks by source choice, familiarity/discovery, diversity and preferences, avoids recording duplicates and repeated tracks, and reports exhaustion. An explicit Service Wave mode is separate; no official provider radio is configured in this preview, so it shows unavailable rather than silently switching modes. Spotify metadata is not playable audio. See [Wave engine](WAVE_ENGINE.md) and [provider limitations](PROVIDERS.md).
- Messenger adds inbox search/unread filtering, per-conversation in-memory drafts, private notification defaults, explicit consent for unencrypted messages where encryption isn't available, and guards against stale account events. See [Focus messenger](FOCUS_MESSENGER.md). Social features require the optional, properly configured backend; local playback does not.
- React and strict TypeScript own the new navigation, More, wide-desktop now-playing, mobile gestures, local lyrics editor and selected controls. The existing native Rust audio core and remaining classic frontend still work through a narrow compatibility bridge. This is a staged migration, **not** a claim that every legacy JavaScript module has been rewritten. Production module chunks are minified; audio ticking, spectrum sampling and drawing do not run through React re-renders.

## Linux (Debian/Ubuntu)

Install [Node.js](https://nodejs.org/en/download) 22.12+ (or a supported newer LTS), stable [Rust](https://rustup.rs/) with Cargo, Git and the [Tauri 2 desktop prerequisites](https://v2.tauri.app/start/prerequisites/). On Debian/Ubuntu:

```sh
sudo apt update
sudo apt install git build-essential pkg-config libssl-dev libwebkit2gtk-4.1-dev \
  libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libdbus-1-dev \
  libasound2-dev patchelf unzip
```

```sh
git clone --branch focus-next --single-branch https://github.com/kotar1223/meowave.git meowave-focus-next
cd meowave-focus-next
npm ci
npm run check:js
npm run web:build
npm run dev
```

`npm run web` opens the browser development UI without launching the native app. `npm run build` builds desktop bundles; `npm run build:appimage` is the project AppImage helper for supported Linux environments. The existing desktop build obtains FFmpeg for supported targets; Linux additionally has `npm run ffmpeg` when necessary. Use `npm run check` with the full Rust toolchain for Clippy and Rust tests. The browser-only smoke suite does not prove native playback or installers.

## Android test APK

The existing [Android workflow](../.github/workflows/android.yml) runs for `focus-next` and uploads a signed **preview** APK only after `apksigner` verification, alignment and package/ABI checks. Find the run for the commit being tested in [GitHub Actions](https://github.com/kotar1223/meowave/actions/workflows/android.yml), then download the artifact with the APK, `SHA256SUMS`, `signature.txt` and `manifest.txt`. A pending or failed run does not mean an APK is available.

This is an arm64-v8a release-mode test APK, application ID `app.meowave.preview` (Meowave Preview), signed with an ephemeral test certificate, not a stable distributable release or a debug APK. It has a separate package from main. Do not remove your regular Meowave installation. A previous **preview** with a different temporary signer cannot be updated in place; only uninstall that preview after backing up its own data. Verify a downloaded artifact with `sha256sum -c SHA256SUMS` and check `manifest.txt` for the expected commit.

For your own native SDK/NDK build, see [Android setup](ANDROID.md); `npm run android:build:debug` is the existing local debug build command. Browser mobile emulation and CI package verification are not tests on a real Android device.

## Offline QA

Run `npm run check:js` and `npm run web:build`, then the test commands below from the repository root. Tests use digital silence, generated diagnostic PCM or original artwork, invented metadata and intercepted mock services, with no live account or external audio access.

```sh
node --test tests/native-audio-ipc.mjs tests/wave-engine.test.mjs tests/messenger-session.test.mjs tests/chat-delivery.test.mjs tests/local-editor.test.mjs
node tests/wave-engine-independent.mjs src/ts/wave-engine.ts
node tests/pulse-qa/palette-unit.mjs src/ts/pulse-palette.ts
node tests/e2e-privacy-unit.mjs src/ts/e2e.ts
```

The Python Playwright tests take a built `dist` and a compatible Chromium executable. Run in an isolated test profile, never against a signed-in profile. The screenshots in this branch's README are actual built-UI previews in Chromium; they use original fixture covers and digital-silence audio. Native device testing and live official provider availability remain separate checks.
