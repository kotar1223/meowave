<h1 align="center">
  <img src="src-tauri/icons/128x128.png" width="72" height="72" alt="Meowave cat wearing headphones"><br>
  Meowave
</h1>

<p align="center">
  Play local files and tracks from different music services in one queue.<br>
  <sub>Windows · Linux · macOS · Android</sub>
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="docs/ANDROID.md">Android</a> ·
  <a href="docs/PROVIDERS.md">Services</a>
</p>

![The full-screen player highlights each line of Last Ferry Home as it plays beside the cover art.](docs/assets/readme/lyrics.gif)

## Start with a song

Start with **Media → My Files → Add files**. No account needed. Choose **Play next** from a track’s menu to hear it after the current song. For a mix, pick a source and start **Wave**.

On Android, swipe up on the mini player. Switch between **Player**, **Lyrics** and **Queue** without interrupting playback.

<p align="center">
  <a href="docs/assets/readme/library-android.webp"><img src="docs/assets/readme/library-android.webp" width="31%" alt="Compact Android library with two playlists per row"></a>
  <a href="docs/assets/readme/player-android.gif"><img src="docs/assets/readme/player-android.gif" width="31%" alt="Switching from the cover to the queue, then lyrics and back to the player"></a>
  <a href="docs/assets/readme/settings-android.webp"><img src="docs/assets/readme/settings-android.webp" width="31%" alt="Android settings with search and shortcuts to music services, sound and appearance"></a>
</p>

<details>
<summary>See the desktop library</summary>

![Desktop playlist grid with the current song and playback controls along the bottom.](docs/assets/readme/library-desktop.webp)

</details>

<sub>Development preview captured in Chromium using the desktop layout and an emulated Android viewport. Some features shown are not in the current public build. The demo uses original artwork, audio and lyrics.</sub>

## Quick start

Install [Node.js](https://nodejs.org/en/download) (20.x from 20.19, or 22.12+), [stable Rust](https://rustup.rs/) and the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/) for your OS.

<details>
<summary>Debian / Ubuntu packages</summary>

```sh
sudo apt update
sudo apt install build-essential pkg-config libssl-dev libwebkit2gtk-4.1-dev \
  libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libdbus-1-dev \
  libasound2-dev patchelf unzip
```

</details>

For a fresh checkout:

```sh
git clone https://github.com/kotar1223/meowave.git
cd meowave
npm ci
npm run dev
```

Already have the project? Run `npm run dev` from its root. For a browser-only preview, use `npm run web` after installing the dependencies. Native features require the app.

<details>
<summary>Build and test commands</summary>

| Command | What it does |
| --- | --- |
| `npm run build` | Build desktop installers in `src-tauri/target/release/bundle/` |
| `npm run check:js` | Check JavaScript syntax and TypeScript types |
| `npm run check` | Build the frontend, then run Clippy and Rust tests |
| `npm run test:e2e` | Run the project’s end-to-end checks |

The desktop build fetches FFmpeg on supported targets. For development, run `npm run ffmpeg` on Windows or Linux, or install FFmpeg separately on macOS.

</details>

## Music services

Catalog search, account access and playback are separate. Spotify and Apple Music tracks play only if Meowave can find a matching recording elsewhere. A match may differ from the original.

Spotify library import requires your own client ID. Configured Android builds can also import YouTube playlists. New Yandex Music, SoundCloud and Deezer account connections are unavailable. VK Music is not supported. [Setup and limitations](docs/PROVIDERS.md)

## Credits

[**kotar1223**](https://github.com/kotar1223) · [Telegram](https://t.me/meowaveplayer) · MIT license

Built with [Tauri](https://tauri.app/), [Symphonia](https://github.com/pdeljanov/Symphonia), [CPAL](https://github.com/RustAudio/cpal) and [Vite](https://vite.dev/). Bundled FFmpeg is licensed separately under [LGPL v3](src-tauri/ffmpeg/LICENSE.txt).
