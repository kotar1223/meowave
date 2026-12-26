# Focus: React + TypeScript frontend

Focus ships **one incremental migration**, not a second application and not a complete rewrite of all JavaScript. Linux and Android load the same local `index.html`. Tauri 2 and its Rust audio/device layer are unchanged. No server, React CDN, account, or remote track is needed to load the shell.

## Run and inspect

Use the project's declared Node version (`^20.19 || >=22.12`). From the repository directory:

    npm ci
    npm run typecheck
    npm run web:build
    npm run web

Open the localhost address printed by Vite. Browser mode tests the UI; it does not emulate Tauri's native IPC or prove provider authorization. Run the existing Linux or Android build separately for those. React marks `html[data-focus-ready=true]` only after a real commit, not merely after downloading JavaScript.

## Ownership

| User-visible behavior | Authoritative source |
| --- | --- |
| Wave / Search / Media / More navigation, active pill and keyboard navigation | `src/ts/focus/Navigation.tsx`, `routes.ts`, `store.ts`; the legacy router still applies view transitions |
| More (profile, people, rooms, chat, ranking and settings) | `MorePage.tsx`, lazy on first visit, live account and badge state |
| Desktop current track + upcoming, ≥1100 px | `DesktopNowPlaying.tsx`, lazy, via `MWFocusPlayer.snapshot()` and `mw:focus-player` |
| Library + Settings section tabs, local choice sheet | `Tabs.tsx`, `ChoiceSheet.tsx`; original select or route remains the value source |
| Mobile full-player panes, touch and drag lifecycle | `MobilePlayer.tsx`, `mobile-gestures.ts`; shared player and lyrics engine retained |
| Local LRC text and timestamp editor | `src/ts/editor/` (local files/text only; existing lyrics transport unchanged) |
| Search hints; large library rows | `SearchHint.tsx` + CSS; `src/ts/row-pages.ts`, 60 initial / 120 per increment, manual keyboard fallback without IntersectionObserver |
| Wave recommendation/audio, queue persistence, login, room messaging backend, provider transport, native downloads | Existing TypeScript, classic JavaScript and/or Rust; not ported to React simply by rendering a button |

The owner `src/ts/focus/entry.tsx` creates one React root and portals directly into existing route/overlay hosts. Keep audio frames, pointer animation, lyric timing and native IPC outside React. Low-frequency immutable snapshots and narrow DOM attribute observers synchronize user-visible state. Keep route IDs and semantic controls stable. The row list is **incrementally expanded**, not fully virtualized; items already viewed stay in the DOM.

The local entry has a basic navigation and native-control fallback if its packaged chunk cannot load.

For future migration, extract a typed view and its read/write interface together; migrate events once; keep transport and preference keys compatible. A complete replacement of `src/app.js` still needs dedicated domain tests and real-device/provider checks; do not identify this package as 100% TypeScript.

## Packaging and QA

All chunks are bundled locally. Default Vite output is minified (use `MEOWAVE_READABLE_BUILD=1 npm run web:build` for debugging). Font packing removes only redundant weight aliases for the same family/subset with strictly identical bytes; each CSS descriptor and Unicode range still resolves to those exact bytes. No icon glyphs or notices were stripped. Set `MEOWAVE_KEEP_FONT_ALIASES=1` for custom styles using old, internal file paths. React/ReactDOM/Scheduler notices are included in `src/vendor/licenses/focus-react.txt`.

Browser checks use local synthetic WAV/metadata with external requests blocked:

    python tests/focus-react-smoke.py dist /path/to/chromium
    python tests/focus-large-library.py dist /path/to/chromium

Tests require Python Playwright and a working Chromium executable. They cover 320/390 px mobile, 1366 px desktop, real control navigation and local playback, and a 1,800-item favorites list, including browsers without IntersectionObserver. They do not authenticate a third-party music provider or test a packaged APK.
