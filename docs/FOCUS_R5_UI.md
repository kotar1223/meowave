# Focus R5 visual iteration

An incremental UI iteration on Focus R4. React navigation, the existing TypeScript wave runtime, native Tauri/Rust transport, local files, preferences, physics and original messenger routes are retained. The app is not rewritten again.

## Wave

The home hero now has one regulation button next to playback/start. The real regulation sheet includes source selection, Meowave/Service mode, character presets, discovery and diversity sliders, seed preferences, reset and start. Appearance is reachable from its real nested **Wave appearance** control (existing Lines/Impulse, palette and glow), and remains available through Settings. Escape dismisses the top dialog only and returns focus to its actual trigger; closing transitions do not intercept pointer events or trap focus. The unsupported service mode cannot start playback or masquerade as an official radio. The unavailable-source section is explicit, rather than a second inline controls block.

## Collections

`#focus-collections-grid` is a naturally scrolling in-flow set of four real library destinations: Favorites, Recent, My Files and Playlists. Counts come from the existing local/loaded Media state and each card opens the corresponding actual tab. The graphic is square; it uses up to four covers from the bounded session-only embedded local artwork cache and otherwise an original CSS geometric cover. No cover is copied into persisted track metadata or sourced from an external album-art service. The counts and art refresh when underlying library state changes; late local cover decoding updates the currently visible home too.

The former pull-up collections drawer is gone. Provider collections are an ordinary accessible disclosure, with no wheel, touch or global scroll interception. Search-enabled flags and account connection flags are not proof of authorized catalogue-feed integration: no official provider collection adapter is registered in this build, so the disclosure explains the limitation and does not invoke `feeds_home` or `feeds_open`. The previous discovery helpers remain isolated; search/catalogue functionality is not expanded by this change.

## Communications

The existing singleton messenger/people/room views remain in their original route and integration. Desktop communication panels are compact (up to 336 px) with the underlying music context reflowed at wide widths; mobile panels use the available screen space and keep transport/navigation accessible. Keyboard and draft/room behavior are retained. No message/account/network protocol is changed.

## Regression commands

```
npm run check:js
npm run web:build
python tests/collections-scroll-smoke.py dist /path/to/chromium
python tests/pulse-library-smoke.py dist /path/to/chromium
python tests/focus-react-smoke.py dist /path/to/chromium
python tests/mobile-compact-smoke.py dist /path/to/chromium
python tests/communications-panel.py dist /path/to/chromium
```

Browser fixtures use only locally generated silent audio, original geometric cover images and synthetic test contacts. All non-fixture traffic is blocked. These tests are browser previews, not native APK, live service/account, realtime server, payment or licensing validation.
