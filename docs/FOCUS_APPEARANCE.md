# Focus appearance

Open **More → Settings → Appearance** to adjust the existing theme, accent, wallpapers, background rendering, and visual presets. The full-player shortcut opens the actual player settings rather than making a second preference store. Your explicit theme, accent, wallpaper and background choices remain independent.

## Wave styles

- **Ribbon** is the fresh default folded light surface.
- **Impulse** is the original soft multi-thread waveform; a previous explicit selection is preserved.
- **Lines** is an additional responsive line visualization.
- Both use the same White / Accent / Artwork modes and adjustable glow. Artwork colors come from the already available cover, including local picker artwork where supported. No remote cover is requested for this effect.
- Both use an available local playback meter for subtle energy/beat response. Silence has no invented beat. Hidden views, reduced motion and power-saving modes stop or simplify motion. The existing classic Wave physics, Aura, wallpaper and Off options remain available.

## Presets and player controls

Seven visual preview cards represent the existing appearance presets. When applying a preset would replace customized active/shared appearance values, Meowave asks first. **Undo** restores the previous appearance within the session until the next manual edit. It is not a permanent history. Inactive-theme settings and independent title/seek/queue preferences are retained; the explicit Reset all command remains separate.

- **Seek style:** Thin (default) or Classic, both straight, applied to the mini and full-player transport. Old Wave preferences migrate to Thin; the legacy disabled-wave preference migrates to Classic. The recommendation Wave itself is unchanged.
- **Title alignment:** left or center for the full-player track and artist title; lyrics alignment stays separate.
- **Full Player:** Player shows only the player. Select Lyrics or Queue to open the corresponding pane; drag the divider or use its arrow keys to resize on wide windows.

Wallpapers still use the existing local file selection. The preview cards illustrate interface presets; they are not a new downloaded wallpaper catalog or OS glass effect.

## Test locally

With the normal frontend toolchain and Python Playwright, build and run the offline tests using a compatible Chromium executable. Tests use synthetic metadata, original artwork and generated diagnostic PCM; no account or external audio source is used.

```sh
npm run check:js
npm run web:build
node tests/pulse-qa/lines-unit.mjs src/ts/pulse-lines.ts
node tests/pulse-qa/palette-unit.mjs src/ts/pulse-palette.ts
python tests/pulse-qa/appearance-next.py dist CHROMIUM SCREENSHOTS
python tests/pulse-qa/preset-appearance.py dist CHROMIUM SCREENSHOTS
MEOWAVE_TEST_PULSE_STYLE=lines python tests/pulse-qa/audio_response.py dist CHROMIUM SCREENSHOTS
MEOWAVE_TEST_PULSE_STYLE=lines python tests/pulse-qa/animation.py dist CHROMIUM SCREENSHOTS
MEOWAVE_TEST_PULSE_STYLE=lines python tests/pulse-qa/palette.py dist CHROMIUM SCREENSHOTS
```
