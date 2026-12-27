# Recent overview / Обзор недавнего

A private, on-device tool in **Media → Recent (Медиа → Недавнее)**. No account, paid level, external service, scheduled task or extra stored data is required.

- The existing history is a deduplicated recent-opening list, limited to 50 distinct tracks. The overview intentionally reports metadata in this bounded list, not time listened, playback events, "top tracks" or full artist statistics.
- Select All, 7 days or 30 days; search the local metadata of titles, artists and albums with multiple case-insensitive terms. The artist metric counts distinct saved artist credits, not resolved individual performers.
- "My files only" narrows the visible result list. Ordinary row actions remain those of Recent; changing the filters does not mutate the existing playback queue, history, favourites or current track.
- "Play matching files" is an explicit new listening action that creates a temporary context from the filtered results backed by the current local-file library. It does not enqueue remote metadata, revive removed local entries, use a paid feature, or run in a joined room. Existing native transport/shuffle/repeat settings remain authoritative.
- Old valid records with missing dates remain searchable via All but are omitted from day ranges. A valid future timestamp (for example after a clock correction) is no newer than the current opening.
- All existing audio import and restore behaviour is unchanged: browser-imported blobs may be lost when closing/reloading the tab. This feature does not verify physical file presence outside the app's normal library/transport checks.

The module is independent of payment and profile surfaces. It introduces no telemetry, permission prompts, service API calls or database changes. During filtering, existing rows still use their original cover rendering and ordinary playback behavior.

## Verify

```sh
npm run typecheck
npm run web:build
node --test tests/recent-history.test.mjs
python tests/recent-overview-smoke.py dist /path/to/chromium [optional-screenshot-directory]
```

The browser smoke exercises actual Media tab controls, synthetic silent WAV import/playback, range/search/local-only filters, RU/EN language switching in Settings, keeping input focus on refresh, the room-membership guard, and explicit local-only queue creation at 320×640, 390×844 and 1366×800. All requests outside a local fixture origin are blocked; no account or external audio used. Native Android/WebKit and physical device playback are not covered by this browser test.
