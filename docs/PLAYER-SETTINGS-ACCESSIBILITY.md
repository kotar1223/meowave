# Player appearance: keyboard and assistive-technology access

This is a focused usability repair for the existing fullscreen player’s settings (also reached through Settings → Appearance → Player appearance). It does not introduce new preferences, change the defaults, reset saved data, or depend on an account.

Previously, pressing Enter on the player's settings icon opened the panel but kept focus on the icon. Tab continued across the controls behind the panel, Escape on a range did nothing, and dismissing the panel could leave focus in hidden content. Five of six sliders and four of five switches had no accessible name.

The panel now:

- Opens as an explicitly named modal with focus on its close button; the covered player's interactive stage is inert. Tab and Shift+Tab wrap through only the currently visible and enabled options. The native nested font chooser retains its own focus and Escape behavior; if the full player closes independently, its child dialog is dismissed too.
- Dismisses on Escape even while a range has focus. Escape, its close button, and clicks outside the sheet within the player return focus to the settings trigger. A desktop window-titlebar click can leave the sheet open; the next Tab recovers focus inside it. Closing the full player instead does not restore focus into it. On opening the appearance shortcut during an entrance animation, bounded, invalidatable focus retries let a WebView finish its transition.
- Provides localized accessible names for all ranges, switches, choice groups and wallpaper actions, plus descriptions for switches that already have explanatory text. Sliders expose their displayed values and units, including the effective lyric font size. Removing a local wallpaper returns focus to the Album mode instead of discarding it when the wallpaper-only controls disappear.
- Shows a high-contrast keyboard focus ring on the dark panel regardless of the app’s light/dark theme or custom accent. Full-player auto-hide no longer obscures a keyboard-focused control when playback continues after the panel closes.

The existing instant-apply settings, persistence, audio transport, wallpaper storage and native font chooser remain the source of truth. This change only addresses the player appearance sheet, not every settings surface.

Offline Chromium regression, using a generated silent WAV and a tiny original PNG:

```sh
npm run typecheck
npm run web:build
python tests/fp-settings-accessibility.py dist /path/to/chromium [screenshots]
```

The test exercises the player and main Settings shortcut in RU/EN, dark/light themes, wide/compact desktop and mobile layouts, reduced motion and standard transitions, full Tab traversal, accessible name/role queries, slider values, keyboard and pointer dismissal, nested font choice, local wallpaper import/clear, preference persistence, focus during auto-hide, and uninterrupted playback. Native Android/WebKit and physical AT were not exercised in this test.
