## Design context

### Users
Meowave is a cross-platform music-library/player for people who listen while working at a desktop or using headphones on a phone. They need immediate real playback, collection access, customization, synchronized lyrics/queue, and optional communication without losing their current song. The existing creator prefers an elegant monochrome music UI, actual app screenshots rather than mockups, a beautiful responsive Wave, square collection art, and a quiet, compact messenger.

### Direction: Noir listening instrument
Three words: deliberate, tactile, atmospheric. Use controlled graphite tones, clear typography, real artwork as the occasional color source, and a distinctive luminous ribbon rather than generic glass-card decoration. The waveform should feel like a physical strip of light even with no track: its ambient motion is decorative, while measured audio response stays honest. Live user-selected theme, color, background physics, reduced motion and power settings remain authoritative.

### Principles
- Actual music/player/library state first; never fake a playable provider or waveform beat. No placeholder popularity or invented collections.
- Desktop behaves like a considered listening desk; mobile like a compact handheld instrument. Both prioritize content and transport over chrome, rather than simply shrinking the same dashboard.
- Square collection artwork is accessible in both a compact quick-access layout and spacious cover-grid layout. Each destination is real, labels readable, rows/states and controls accessible.
- Use motion at the moments that convey change: route entry, artwork/track changes, feedback. Do not animate layout or add a new per-frame React state loop. Gate all new motion with user power/accessibility/visibility preferences.
- Retain the verified R6 behavior, including native mobile compatibility boundaries, existing audio/customization, no unsupported external provider integrations, quiet compact messenger, source honesty, and fallback controls.

## Implemented refinements

- Fresh unsaved Wave uses the original translucent Ribbon shape: a closed folded light surface, fine contours and the existing actual palette/glow/physics/analyser. Explicit prior Impulse or Lines selections stay untouched; all three are real accessible appearance choices.
- The Wave stage is asymmetric and has one Regulation. The device-local Covers toggle switches actual four collection destinations between compact rows with square art and spacious square tiles; no new data or drawer. Mobile shows a truthful text-only player status/source and retains all existing controls.
- A small strict TypeScript motion owner adds one-shot route/track entrance cues, never on audio progress or fake state. Native render suspension, off/Lite/reduced/hidden and overlays clear its scheduled work. Existing Wave motion remains separate and measured-local-audio-only.
- Full Player now has a separate bounded active local artwork presentation. If an already validated local File has a valid 160px gallery thumb, its real embedded raster may be decoded once for a visible full Player at up to 480px/128KiB JPEG, never upscaled. One resident and one in-flight job; latest selection wins with stale-result revocation. Closed/hidden/native-suspended player releases it. No gallery cache increase, metadata mutation, thumbnail palette change, upload, social/share/persistence or URL fetch. Only the existing cover layer repaints on late arrival; transport, lyrics and queue are not restarted. The thumbnail remains the fallback if the high-resolution decode is unavailable.

## Verification

```
npm run check:js
npm run web:build
node --test tests/focus-r7-geometry.test.mjs tests/active-local-cover.test.mjs
python tests/focus-r7-ui.py dist /path/to/chromium
python tests/local-player-art.py dist /path/to/chromium
```

Existing R6 tests continue to validate mobile native-shaped startup and real control gestures, source honesty, actual local playback, palette, 1800-row anchored loading, compact communication and updater/manual APK behavior. Browser and simulated native/CSS checks do not replace exact APK emulator/device validation.
