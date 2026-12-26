# Focus R6 — native Android feedback iteration

R6 addresses the actual R3 device UI recording and additional R5 browser review. No external recording, artwork, account, provider catalog, or media was used in development tests. The native application still uses the existing Tauri/Rust transport; this is a bounded frontend correction.

## Startup and compatibility

- The viewport/charset declarations precede boot and device detection. A real Android/iOS shell cannot inherit the developer browser's persisted `?mobile=0` override. Physical screen orientation (or screen size) is preferred over keyboard-shortened `innerHeight`, and actual visual-viewport dimensions are exposed to scoped mobile CSS. The keyboard flag depends on an editable control and a measured viewport shrink; physical rotation is still handled.
- DOM-only capability flags cover CSS `:has()`, `dvh`, `color-mix`, `oklch`. Scoped fallback CSS avoids observed clipping in simulated older-engine conditions; the supported engine baseline and native OS still matter. This is not a guarantee of full functionality in arbitrary obsolete WebViews.
- A packaged watchdog distinguishes a missing modern core module from a missing baseline script. If the classic app initialized, its existing Media/Settings/local file controls remain reachable; Wave and modern missing controls are explicitly unavailable. If the baseline failed too, a visible restart/update-WebView message is shown, without claiming the app is usable. The normal isolated React entry-chunk fallback remains in place. No network retries, additional player/router, or provider fallback is introduced.
- Fresh handheld locale is selected from the supported Russian/English navigator language entries; explicit saved preference always wins.

## Actual UI

- Fresh Android Media opens Favorites instead of Files; desktop defaults to Playlists, with Favorites, Playlists, Recent, Files and Artists visibly ordered. Explicit Media tab choices are persisted under a dedicated local preference. Programmatic import and collection deep-links use temporary actual tabs; normal entry returns to the chosen preference. Dismissing an overlay returns to the actual underlying tab. Add Files/Shuffle are on Files only, while the actual Wave Add Music and sidebar import actions still navigate there intentionally. No empty mobile transport is displayed. Once a track exists, mobile shows the actual cover/title button with keyboard access rather than a duplicate fullscreen icon; tapping artwork/title and pulling up open the existing player; a horizontal swipe changes tracks once. A dragged gesture suppresses its synthetic click so playback and navigation are not duplicated. Desktop controls remain available.
- Search chips preserve scroll on metadata repaint, disclose selected source, and reveal it on selection or entering Search without an extra network request. Compact communication and settings panels retain real routes/actions; smaller-screen CSS makes final privacy controls reachable.
- Wave local groups are Favorites, Recent, Playlists, Files. No official authorized provider Wave adapter is registered; the Service mode accurately says it is unavailable and cannot silently fall back to private provider playback. This does not claim that search metadata, a connected account flag, or an active manually chosen track authorize an automatic service radio.

## Shimmer

A capped/rounded hardware concurrency or RAM report no longer disables motion by itself. Low-power reports use a reduced decorative vector-animation budget and at most ~15 Hz local analyser reads; normal local analyser reads stay ~29 Hz. Motion on handheld Wave is more visible, without a synthetic beat. Explicit system reduced motion, Lite mode, background Off/Aura/wallpaper, hidden/occluded view and native render suspension are respected. Actual native render-state changes wake the SVG state immediately; visible geometry and viewport events supplement intersection callbacks. Literal SVG stop colors provide a static fallback when a WebView cannot resolve custom color properties in presentation attributes. Appearance explains the color fallback, motion state, and actual-local-analyser-only beat response. Existing user palette/glow/physics preferences are preserved.

## About

Android/iOS native update checks and installs are unavailable in this version. About now correctly shows a manual-update explanation and disabled check instead of claiming the installed Beta 3.4 is the latest release. `src/build-info.js` is the default source marker; Android preview/native-QA CI writes the same local-only marker with validated branch, full commit and package identity. A recognized, valid Preview/Native QA marker is shown with the actual app version, short commit and branch; it never replaces the trusted updater for ordinary desktop release/source workflows. No automatic APK check, install, fetch or signature relaxation was added.

## Test scope

```
npm run check:js
npm run web:build
python tests/native-webview-ui.py dist /path/to/chromium
python tests/mobile-updater-ui.py dist /path/to/chromium
python tests/focus-degraded-shell.py dist /path/to/chromium
python tests/focus-react-smoke.py dist /path/to/chromium
python tests/mobile-compact-smoke.py dist /path/to/chromium
```

The first test uses real Android-shaped Chromium UI, actual local silent files, and simulated native orientation/keyboard/render events and reported CPU/RAM. It deliberately blocks the packaged modern entry, then both modern and classic entries to validate recovery. The updater test mocks only native IPC and verifies zero check/install/pull calls, source/preview/native-QA identity and language. These remain browser surrogates, not proof of an installation on the user's Samsung. Native QA must separately install the exact matching APK and inspect real Android WebView behavior before release claims.
