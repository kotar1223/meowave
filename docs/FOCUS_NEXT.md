# Focus Next: development preview

`focus-next` is a development branch. It does not replace `main`, the release channel, or your installed Meowave app. Back up your settings and local media before testing.

## What changed

- Four primary destinations (Wave, Search, Media, More), an additional now-playing/queue panel on wide desktops, and touch-friendly mobile library and player controls.
- Focus uses black, white and neutral gray for its fresh default appearance. Existing explicitly saved theme, accent, wallpaper and player-background preferences still take precedence. In Wave Appearance, Ribbon is the fresh default visualization; explicit Impulse and Lines choices remain available and are preserved. Choose the classic Wave or Aura background mode to use the previous background physics, or turn the background off. See the [Noir redesign](FOCUS_R7_DESIGN.md).
- Wave appearance is independent of the global accent: white, accent or available artwork colors and an adjustable glow. Playback response follows the existing local audio analyzer, not a simulated beat. Idle decorative shimmer is more visible, and uses a lower rendering budget on devices reporting low hardware capability. It does not imitate beat response. Motion stops when hidden, reduced, or disabled. Missing, inaccessible or single-hue artwork falls back to white; it is not downloaded by the palette feature. All three authored visualizations are independent of white/accent/artwork color and glow. Short, state-based route/track transitions are also gated by native render visibility, reduced motion, Lite and background-off settings. The HTML/Android file picker can extract supported embedded raster MP3 ID3v2.3/2.4 APIC and FLAC PICTURE covers into a bounded, session-only presentation cache. An already validated embedded cover can be decoded into a single larger, temporary full-player cover (up to 480px/128KiB) while that player is visible; gallery thumbnails remain 160px. The native Linux path importer remains filename-based; it does not yet extract embedded artwork. Missing or unsupported covers display the white fallback. See [local artwork scope](FOCUS_LOCAL_ART.md).
- Meowave Wave is an app-owned, local-first recommender. It creates a finite queue from eligible local files, ranks by source choice, familiarity/discovery, diversity and preferences, avoids recording duplicates and repeated tracks, and reports exhaustion. An explicit Service Wave mode is separate; no official provider radio is configured in this preview, so it shows unavailable rather than silently switching modes. Spotify metadata is not playable audio. See [Wave engine](WAVE_ENGINE.md) and [provider limitations](PROVIDERS.md).
- Wave settings share a single Regulation entry, including the visualization appearance. The old collections drawer is replaced by compact or spacious square-cover collections populated from actual favorites, recent plays, playlists and local files. Layout selection is persisted locally. Mobile Media opens Favorites by default, desktop Playlists; your explicit tab choice is saved, and import/navigation does not permanently change it. Android mini-player artwork and title open the full player, with separate transport actions.
- More and the compact Communications panel provide access to the actual chats, friends, requests and rooms without stopping playback; on a phone the panel adapts to a sheet. [Communication behavior](FOCUS_COMMUNICATIONS.md).
- Appearance includes built-in visual presets with confirmation and a one-level session undo, independent player title alignment, and seek style. The dedicated Queue and Lyrics tabs open resizable panes on wide windows. [Appearance controls](FOCUS_APPEARANCE.md).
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

The existing [Android workflow](../.github/workflows/android.yml) runs for `focus-next` and uploads a signed **preview** APK only after `apksigner` verification, alignment and package/ABI checks. Find the run for the commit being tested in [GitHub Actions](https://github.com/kotar1223/meowave/actions/workflows/android.yml), then download the artifact with the APK, `SHA256SUMS`, `signature.txt`, `manifest.txt` and `frontend-SHA256SUMS`. A pending or failed run does not mean an APK is available.

This is an arm64-v8a release-mode test APK, application ID `app.meowave.preview` (Meowave Preview), signed with an ephemeral test certificate, not a stable distributable release or a debug APK. It has a separate package from main. Do not remove your regular Meowave installation. A previous **preview** with a different temporary signer cannot be updated in place; only uninstall that preview after backing up its own data. Verify a downloaded artifact with `sha256sum -c SHA256SUMS` and check `manifest.txt` for the expected commit. The in-app About screen also identifies the preview commit and branch; mobile updates are installed manually, not through the desktop release updater.

For your own native SDK/NDK build, see [Android setup](ANDROID.md); `npm run android:build:debug` is the existing local debug build command. Browser mobile emulation and CI package verification are not tests on a real Android device. The separate [offline native emulator QA](FOCUS_NATIVE_QA.md) uses an isolated x86_64 debug package, not the arm64 preview. A native QA run only counts after its actual embedded-asset and WebView checks pass.

## Offline QA

Run `npm run check:js` and `npm run web:build`, then the test commands below from the repository root. Tests use digital silence, generated diagnostic PCM or original artwork, invented metadata and intercepted mock services, with no live account or external audio access.

```sh
node --experimental-strip-types --test tests/focus-r7-geometry.test.mjs tests/active-local-cover.test.mjs tests/native-audio-ipc.mjs tests/wave-engine.test.mjs tests/messenger-session.test.mjs tests/chat-delivery.test.mjs tests/local-editor.test.mjs tests/local-art.test.mjs tests/local-art-cache.test.mjs
node tests/wave-engine-independent.mjs src/ts/wave-engine.ts
node tests/pulse-qa/palette-unit.mjs src/ts/pulse-palette.ts
node tests/e2e-privacy-unit.mjs src/ts/e2e.ts
```

The Python Playwright tests take a built `dist` and a compatible Chromium executable. Run in an isolated test profile, never against a signed-in profile. The screenshots in this branch's README are actual built-UI previews in Chromium; they use original fixture covers and digital-silence audio. Native device testing and live official provider availability remain separate checks.
