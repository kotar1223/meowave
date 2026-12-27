# Personal queue order

The full-player **Queue → Order** action enables adjacent up/down moves. **Done** returns to the ordinary queue. This is free, independent of login and supporter tiers, and does not change the playing song, position, shuffle/repeat settings, source, or saved playlist. It edits only the existing current personal schedule; the next normal playback advance consumes the new first entry.

- Available only when at least two upcoming tracks exist in a personal queue. The automatic Wave and joined room schedules are intentionally not editable through this action.
- Native buttons are operable by keyboard or touch. The same move control keeps focus after a successful swap; a boundary button exposes `aria-disabled`, is outside normal tab order, and cannot act. It can retain the keyboard user's focus after movement to the first/last row. A live status announces the moved track's new position.
- An edit-mode row is not a jump-ahead command. Exit with Done to play a selected queued track. Existing remove/clear actions remain available.
- Entries are moved by their exact adjacent occurrence in the visible queue snapshot, not by a potentially repeated track id. If auto-advance or another action has changed that pair, stale controls do not reorder the new item.
- The full-player renderer's existing 300-row display cap remains. Moves operate between visible adjacent rows.
- The 320px touch layout hides *only* upcoming artwork while editing to retain the title and full-size controls; the playing entry's cover and ordinary queue artwork are untouched.

## Verification

```sh
node --check src/app.js
npm run typecheck
npm run web:build
python tests/queue-order-smoke.py dist /path/to/chromium [optional-screenshot-directory]
```

The smoke uses actual full player / queue controls and synthetic silent local WAVs. It checks keyboard/touch adjacent swaps, exact focus, boundary handling, stale snapshots, room/Wave guards, narrow layout, and real playback of the reordered first entry with Next. Tested local Chromium at 320×640, 390×844, 1366×800 and 800×500; native Android/WebKit and remote providers not exercised.
