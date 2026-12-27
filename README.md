<h1 align="center">
  <img src="src-tauri/icons/128x128.png" width="80" height="80" alt="Meowave cat wearing headphones"><br>
  Meowave
</h1>

<p align="center">
  <strong>Your music. One queue.</strong><br>
  A desktop-first music player with a touch-friendly Android interface.<br>
  Start with your own music files, build a library, and explore supported music integrations.
</p>

<p align="center">
  <a href="https://github.com/kotar1223/meowave/releases/latest"><strong>Download Windows beta</strong></a> ·
  <a href="#quick-start">Build from source</a> ·
  <a href="docs/ANDROID.md">Android</a> ·
  <a href="https://t.me/meowaveplayer">Telegram</a>
</p>

<p align="center">
  <sub>Focus Next development preview · Tauri 2 · Rust · Vite · React + TypeScript migration · MIT for original project code</sub>
</p>

> **Focus Next** is a separate development branch, not the current public Windows release. See [what changed and how to test on Linux or Android](docs/FOCUS_NEXT.md) and [the Noir design](docs/FOCUS_R7_DESIGN.md).
>
> **R7.2 is an experimental development preview, not a verified Android release.** Browser regressions and [regular CI](https://github.com/kotar1223/meowave/actions/runs/51888255900) passed. The [isolated Android x86 test](https://github.com/kotar1223/meowave/actions/runs/51888255904) built and installed the app, verified bright status-bar symbols, and observed all five setup touches with the final setup-hidden/app-ready DOM state. The sources frame was intermittently blank and the first Home screenshot/ADB capture timed out. Native Home and playback on a real ARM64 phone remain unverified. The Android-layout images below are Chromium previews, not native APK screenshots. Service Wave remains unavailable without an authorized official radio integration; Meowave Wave is local-first. The React/TypeScript migration is staged. [Read the exact test limitations](docs/FOCUS_R72_ANDROID.md).


![Meowave Focus Wave and the desktop now-playing panel](docs/assets/readme/focus-next-wave-desktop.webp)

## A player that feels like yours

- **Your library, first.** Play your own audio files without connecting a music account. Build playlists and manage one playback queue.
- **A dedicated full-screen player.** Artwork, lyrics and queue views keep what matters in reach.
- **Meowave Wave.** Build a finite discovery queue from available local files, adjust the character and diversity in one Regulation panel, and learn from your listening preferences. Choose Service Wave separately; no official provider radio is configured in this preview. Meowave collections show your favorites, history, playlists and files as actual square-cover collections with a compact or spacious grid layout.
- **Ribbon, Impulse and Lines.** Responsive Wave visualizations with white, accent or actual available artwork colors and adjustable glow. The new Noir listening layout uses an original folded-light Ribbon on fresh installations; previous style choices stay available. Visible idle shimmer and short state transitions have a lighter rendering budget on weaker devices; reduced-motion and disabled settings stay static. Classic background physics and Aura remain options.
- **Local artwork.** Supported embedded MP3/FLAC raster artwork is read only from user-selected HTML/Android picker files and stays in a bounded in-memory view cache, with a larger temporary cover only for the open player. The native Linux path importer still uses filename metadata.
- **One clean interface.** Four primary destinations on desktop and Android, and a wide-screen now-playing panel with your next tracks. Profile, friends, chats, rooms, rankings and settings are grouped in More; a compact Communications panel gives quick access without interrupting playback.
- **Make it personal.** Adjust the appearance and sound settings; use the mobile interface with familiar touch gestures.

These features describe the project under development. The public beta and the current source are not identical, and provider-dependent features can change.

### Desktop and mobile browser previews

<p align="center">
  <a href="docs/assets/readme/focus-next-wave-android.webp"><img src="docs/assets/readme/focus-next-wave-android.webp" width="31%" alt="Focus Wave with an active local recommendation queue"></a>
  <a href="docs/assets/readme/focus-next-media-android.webp"><img src="docs/assets/readme/focus-next-media-android.webp" width="31%" alt="Focus mobile local library"></a>
  <a href="docs/assets/readme/focus-next-player-android.webp"><img src="docs/assets/readme/focus-next-player-android.webp" width="31%" alt="Focus mobile full-screen player"></a>
</p>

[Idle Wave on Android](docs/assets/readme/focus-next-idle-android.webp) · [Regulation on Android](docs/assets/readme/focus-next-regulation-android.webp) · [Collection covers](docs/assets/readme/focus-next-collections-android.webp) · [More hub on Android](docs/assets/readme/focus-next-more-android.webp) · [Wave appearance controls](docs/assets/readme/focus-next-wave-look-android.webp) · [Lines on Android](docs/assets/readme/focus-next-lines-android.webp) · [Appearance presets](docs/assets/readme/focus-next-presets-android.webp)

<details>
<summary>Explore the desktop library</summary>

![Focus desktop local library and next tracks](docs/assets/readme/focus-next-media-desktop.webp)

![Focus desktop full-screen player and queue](docs/assets/readme/focus-next-player-desktop.webp)

![Focus More hub with social areas and settings](docs/assets/readme/focus-next-more-desktop.webp)

![Regulation on desktop](docs/assets/readme/focus-next-regulation-desktop.webp)

![Idle Wave on desktop](docs/assets/readme/focus-next-idle-desktop.webp)

![Collection cover grid](docs/assets/readme/focus-next-collections-desktop.webp)

![Optional Lines Wave visualization](docs/assets/readme/focus-next-lines-desktop.webp)

</details>

<details>
<summary>Compact communication panels</summary>

![Desktop chat panel and the continuing player](docs/assets/readme/focus-next-comms-desktop.webp)

[Compact Android room participants panel](docs/assets/readme/focus-next-comms-android.webp)

<sub>Offline interface fixtures: fictional contacts and room, test-only crypto availability, no actual messages sent or room joined.</sub>

</details>

<sub>Actual Focus development UI captured in Chromium at desktop and Android-emulated viewports. Original procedural artwork and generated silent MP3 and WAV files with invented metadata; no live music services or accounts. These screenshots are not photos of a native APK or the current public build.</sub>

## Get Meowave

| Platform | Availability |
| --- | --- |
| Windows x64 | [Latest public beta installer](https://github.com/kotar1223/meowave/releases/latest) |
| Linux / macOS | Build from source using the desktop toolchain below. No current public installer is listed in the latest release. |
| Android | [Build or test an APK](docs/ANDROID.md). The Focus branch has a separate signed preview workflow, not a public release. See [Focus preview APK](docs/FOCUS_NEXT.md#android-test-apk). |
| Browser | Run the UI preview locally with `npm run web`; desktop and Android native playback features need the app. |

The latest release page contains Beta 3.4 for Windows. Back up your local settings and library before replacing an older beta. Development APKs can use different signing keys; see the Android guide before attempting an update.

### Start listening

Open **Media → My Files → Add files** and choose audio you have the right to use. No music-service sign-in is required for local playback. To add a track to the current queue, open its menu and choose **Play next**.

On Android, swipe up on the mini player to open the full-screen player; switch between **Player**, **Lyrics** and **Queue**.

## Quick start

Install [Node.js](https://nodejs.org/en/download) (20.19+ in the 20.x series, or 22.12+), [stable Rust](https://rustup.rs/) and the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/) for your OS.

<details>
<summary>Debian / Ubuntu prerequisites</summary>

```sh
sudo apt update
sudo apt install build-essential pkg-config libssl-dev libwebkit2gtk-4.1-dev \
  libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libdbus-1-dev \
  libasound2-dev patchelf unzip
```

</details>

```sh
git clone --branch focus-next --single-branch https://github.com/kotar1223/meowave.git
cd meowave
npm ci
npm run dev
```

| Command | Purpose |
| --- | --- |
| `npm run web` | Browser-only UI preview |
| `npm run build` | Build desktop installers in `src-tauri/target/release/bundle/` |
| `npm run check:js` | Check JavaScript syntax and TypeScript types |
| `npm run check` | Build the frontend, then run Clippy and Rust tests |
| `npm run test:e2e` | Run end-to-end checks |

The desktop build fetches FFmpeg for supported targets. For development on Windows or Linux, run `npm run ffmpeg` if needed; on macOS, install FFmpeg separately. For local Android builds, use [the Android guide](docs/ANDROID.md).

Cloud and social features are optional and have separate backend requirements. Developers can consult the [Supabase setup notes](supabase/README.md); a local-only listener does not need to deploy a database.

## Voluntary support

Meowave's core player and stable releases are free. Telegram Stars support, when available, is a voluntary one-time contribution. The deployed v20 bot uses a linked Meowave profile for cumulative supporter rewards; this development branch's v22 code adds an optional contribution **without a Meowave profile or rewards**, disabled by default and not deployed. A development branch does not enable payments. See [support and refund guidance](docs/SUPPORTERS.md).

## Accounts and music services

Meowave does not provide a music catalogue of its own. Catalog metadata, library import and audio playback are distinct capabilities.

- **Local files:** use audio you own or are authorized to play.
- **Spotify:** library metadata import through your own registered client and official authorization; it is not a Spotify DRM playback or download integration.
- **Other services:** availability varies by build, provider and permitted API access. New Yandex Music, SoundCloud and Deezer account connections are not configured, and VK Music is unavailable.

Read [provider setup and current limitations](docs/PROVIDERS.md) before connecting an account. Use official authorization, honor the service's terms, and only play or export media when you have the necessary rights. Meowave does not grant those rights or a subscription to any provider.

## Under the hood

| Directory | Role |
| --- | --- |
| [`src/`](src/) | Application UI, React/TypeScript modules, classic compatibility layer, styles and mobile layout |
| [`src-tauri/`](src-tauri/) | Rust backend, native playback and platform integrations |
| [`supabase/`](supabase/) | Optional cloud and social data schema |
| [`tests/`](tests/) | Test suite |
| [`docs/`](docs/) | Setup documentation and project site |

The frontend is [a staged React migration](docs/FOCUS_REACT.md), not a full replacement of every legacy JavaScript module. The native audio core remains Rust.

Built with [React](https://react.dev/), [Tauri](https://tauri.app/), [Symphonia](https://github.com/pdeljanov/Symphonia), [CPAL](https://github.com/RustAudio/cpal) and [Vite](https://vite.dev/).

## Help build a better player

Meowave is a community project in beta. If you like the idea, a GitHub star, a reproducible bug report, or a contribution goes a long way.

- [Report an issue or suggest an improvement](https://github.com/kotar1223/meowave/issues)
- [Contributing guide](CONTRIBUTING.md)
- [Project updates on Telegram](https://t.me/meowaveplayer)

Please keep account credentials, tokens, private media and personal information out of public issues and screenshots.

## License and credits

Original Meowave project code that its maintainers have the right to license is available under the [MIT License](LICENSE). Third-party software, fonts, branding and assets retain their respective rights and licenses; see [third-party notices](THIRD_PARTY_NOTICES.md).

Maintained by [kotar1223](https://github.com/kotar1223) and [contributors](https://github.com/kotar1223/meowave/graphs/contributors). Meowave is not affiliated with or endorsed by the music services referenced in its documentation.

