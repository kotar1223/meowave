# Focus R7.2: Android first-run corrections

The R7.1 isolated Android QA APK was built, installed and actually launched
on API 35 x86_64/WebView 124. It rendered the setup screens and observed
four successive step changes. After the fifth touch, the WebView socket and
independent ADB capture stopped responding. No JS exception or ANR was
established; the main interface and playback were **not** proven on that run.
The real-phone ARM64 experience is a separate test. Browser screenshots and
an x86 emulator must not be presented as a verified phone build.

## Actual R7.2 result and experimental ARM64 preview

The [ordinary CI](https://github.com/kotar1223/meowave/actions/runs/51888255900)
and independent Chromium regressions passed. The [native R7.2 QA run](https://github.com/kotar1223/meowave/actions/runs/51888255904)
built the exact isolated x86 debug package (including the Kotlin status
contrast), verified its embedded assets, installed it in the offline-caged
API 35 emulator and initialized the actual WebView. Real setup screenshots
showed light status symbols on the dark strip. The source labels were
verified in the actual DOM, with no falsely linked accounts, but the
corresponding native source frame was intermittently blank. The fifth
hit-tested touch reached the actual setup-hidden and static app-ready
DOM state. Then the required first Home ADB screenshot failed twice, ADB
became unresponsive, and subsequent native Home/player/transport checks
could not run. No definitive JS exception or ANR/root cause was established.

The separate ARM64 package offered by the `focus-next` branch is only an
**experimental test preview** (`app.meowave.preview`, ephemeral certificate),
not a certified release or evidence that physical Android playback works.
It may be evaluated optionally; keep the regular installation and back up
data before considering removal. Different preview signing certificates
cannot be used for in-place updates. Actual phone testing remains pending;
there will be no implied native pass from Chromium or a successful APK build.
Service Wave still has no authorized official radio connector. The
React/TypeScript frontend migration remains staged.


This narrow follow-up separates setup completion from full-screen mobile
entrance effects, pauses the hidden foreground Wave (and mobile hidden
legacy background work) until the appropriate real lifecycle state, and
retains normal visible Wave, route, player and selected background motion.
The setup no longer claims a public catalog is a connected account. Only
an actual profile from the existing supported Spotify OAuth flow can receive
its account-linked marker; query/source switches remain preferences, not
account login or radio authorization. No additional provider integration,
credentials, music retrieval or playback workaround is introduced.

The native generated Android activity uses a dark status-strip protection
bounded by actual status bar insets and light status symbols. Its drawable
has no hitbox, consumes no insets and does not change app layout or theme.
The generator only edits the known pristine activity or its own exact
previous output, and refuses custom activity edits. Node fixtures validate the generator; the native R7.2 run additionally
compiled the activity and captured the bright status symbols during setup.
That visual evidence does not establish that the main interface works.

The optional isolated native action keeps the exact offline IPv4/IPv6
cage and actual ADB/DevTools checks. Its SwiftShader renderer selection and
3 GB guest memory are runner configuration updates, not a proven explanation
of the earlier stall or evidence of performance on a weak physical phone.
The test records actual, hit-tested setup transitions and screenshots; it
must fail if it cannot observe the real state, without synthetic navigation.

Local validation (Node 24, Python Playwright, official Chromium executable):

```sh
npm ci
npm run check:js
npm run web:build
node tests/run-e2e.mjs
node --test tests/android-system-chrome.test.mjs
python tests/native-offline-state.test.py
python tests/onboarding-handoff.py dist /path/to/chrome-headless-shell
```
