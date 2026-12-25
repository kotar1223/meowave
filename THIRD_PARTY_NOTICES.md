# Third-party notices and license scope

The repository's [MIT License](LICENSE) is intended for original Meowave software and associated documentation for which the project can grant permission. It does not relicense third-party work or transfer ownership of material contributed by others.

## Separately licensed components

This is a guide to known third-party material in or referenced by the repository, not a complete license manifest for every binary release or transitive dependency.

| Component | Repository location / source | Upstream license information |
| --- | --- | --- |
| FFmpeg | [`src-tauri/ffmpeg/`](src-tauri/ffmpeg/) and separately downloaded desktop sidecars | The repository contains [LGPL v3](src-tauri/ffmpeg/LICENSE.txt). Verify the license and corresponding source obligations for each distributed build; different FFmpeg configurations can have different terms. |
| Inter | `src/vendor/fonts/Inter-*.woff2` | [SIL Open Font License 1.1](https://github.com/rsms/inter/blob/master/LICENSE.txt) |
| Inter Tight | `src/vendor/fonts/InterTight-*.woff2` | [SIL Open Font License 1.1](https://github.com/google/fonts/blob/main/ofl/intertight/OFL.txt) |
| Golos Text | `src/vendor/fonts/GolosText-*.woff2` | [SIL Open Font License 1.1](https://github.com/google/fonts/blob/main/ofl/golostext/OFL.txt) |
| JetBrains Mono | `src/vendor/fonts/JetBrainsMono-*.woff2` | [SIL Open Font License 1.1](https://github.com/JetBrains/JetBrainsMono/blob/master/OFL.txt) |
| Material Symbols | `src/vendor/fonts/MaterialSymbolsRounded.woff2` | [Apache License 2.0](https://github.com/google/material-design-icons/blob/master/LICENSE) |
| Supabase JavaScript client | `src/vendor/supabase.js`, referenced in frontend dependencies | [MIT upstream](https://github.com/supabase/supabase-js/blob/master/LICENSE); retain the notices applicable to the bundled version and its dependencies. |

Additional dependency versions can be inspected in [`package-lock.json`](package-lock.json) and [`src-tauri/Cargo.lock`](src-tauri/Cargo.lock). Their licenses and required notices remain applicable.

Before distributing a build, check the exact upstream version and provenance of bundled dependencies and fonts, include all license texts and notices required by those versions, and satisfy any redistribution/source obligations. The links above are a starting point, not a substitute for that release audit.

## Artwork, integrations, and media

The MIT code license does not grant rights to third-party service names, trademarks, album covers, lyrics, recordings, badge artwork or other media. Any project logo or visual asset without an explicit separate grant is not automatically licensed for reuse under MIT. The Quasar integration kit in [`quasar_id_kit/`](quasar_id_kit/) has no separate license declaration in this repository; confirm permission and applicable terms before redistributing it.

The repository does not grant rights to media accessible through connected services. Users and distributors must respect applicable author rights and provider terms. Keep all existing copyright and attribution notices.
