# Focus R7.2: Android first-run corrections

The R7.1 isolated Android QA APK was built, installed and actually launched
on API 35 x86_64/WebView 124. It rendered the setup screens and observed
four successive step changes. After the fifth touch, the WebView socket and
independent ADB capture stopped responding. No JS exception or ANR was
established; the main interface and playback were **not** proven on that run.
The real-phone ARM64 experience is a separate test. Browser screenshots and
an x86 emulator must not be presented as a verified phone build.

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
previous output, and refuses custom activity edits. This Kotlin change
requires Android build and real screenshot verification; Node fixtures
validate the generator, not the native rendering itself.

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
