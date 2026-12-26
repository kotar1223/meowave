# Meowave Wave: own recommendations and provider waves

This is a technical checkpoint for the next Wave UI, not a claim that every
existing provider has an authorized playable catalog. The current module
`src/ts/wave-engine.ts` is a pure, offline metadata recommender. It does not
open media, read files, issue service requests, use a login/token, or change
the currently playing track. The full application adapter and new setting
screen are a separate integration step.

## 1. Why the old Wave cannot really mix sources

- `src/ts/discover.ts:waveSource()` chooses one service. Automatic mode tries
  Yandex first, then the first enabled/connected source among a few others.
- `ymBatch()` receives a provider rotor queue; `mixBatch(src)` gathers several
  radios/search results, but on a single selected provider. The order depends
  on those provider replies, not a common Meowave scoring model.
- Empty responses can fall into legacy wave generation; `waveRetune()`
  replaces the pending queue. Feedback sent to a provider does not form a
  consistent Meowave profile across legitimately available local sources.
- Connected account, search metadata, and the ability to play a recording are
  different. A login or a metadata catalog is not authorization for playback.

Existing provider-specific behavior is kept as a separate user-selected mode
only where a documented, authorized radio+playback integration is actually
configured. The new core does not make an unsupported integration work.

## 2. Two distinct modes

| Setting | Meaning |
| --- | --- |
| **Wave Meowave / Волна Meowave** | Meowave owns ranking, deduplication, diversity and feedback. Sources contribute eligible tracks/metadata, not a pre-decided queue. |
| **Service Wave / Волна сервисов** | The user explicitly selects an available authorized provider radio. This mode is only enabled when the adapter advertises official radio *and* authorized playback. |

Persist the mode and provider choice locally. A missing provider means
"Provider Wave unavailable"; never silently call the local mode or a different
provider and present it as that radio. Metadata-only connections may still
inform the Meowave taste profile without being eligible for playback.

`resolveWaveDispatch` enforces these decisions without network calls.
A service's button must not be enabled merely because it appears connected.

## 3. Source and track adapter contract

Each source advertises a stable ID, whether the user enabled it, current
availability, and one explicit access capability:

- `local`: files actually selected by the user or already confirmed in their
  authorized local media library, playable without a network request;
- `authorized-playback`: a separately configured official playback connector;
- `metadata-only`: authorized metadata already made available to this app;
- `unavailable`: missing capability, declined permission, unavailable device,
  or an integration not configured.

`officialRadio` is separate and must not be inferred from service identity.
The current app audit does not establish a newly usable official radio
connector. Start with locally available files. The app can show a provider's
status without claiming it can play a catalog.

For the local adapter, a current picker File/object URL or a confirmed
authorized file registration must exist. After a browser/WebView restart a
revoked blob no longer counts. Do not fetch a replacement recording. An
offline entry whose existing playback code would fall back to a remote source
should **not** enter this first local-only adapter until it has a guaranteed
local-only playback route.

Candidate references contain stable opaque source/track IDs, actual available
metadata (title, artist, album, duration, optional ISRC, genre tags), and
validated per-track readiness. Keep actual file locations and any connector
handle in the playback adapter instead of the recommendation profile. Never
use a raw download URL, account credential or local file path as an ID.

A track must be ready, belong to a selected enabled and currently playable
source, and not be blocked. Metadata-only favorites/artist preferences are
separate taste signals. Cached discovery responses keep source provenance and
availability; they do not become playback rights or a fresh playable file.

## 4. Ranking and taste model

`planMeowave` accepts a candidate snapshot, explicit settings, current/queued
and session-heard references, recent history, local feedback, and optional
already authorized favorite metadata. It returns an ordered, bounded batch
(default 25, max 100), counts by actual source, and a reason.

- Discovery slider: 0 favors familiar/favorite tracks, 100 raises unheard
  tracks, without discarding all familiar tracks or inventing similarity.
- Artist, genre, and exact track seeds are understandable preferences. Missing
  tags are unknown, not guessed genre/language labels. When a seed does not
  match the eligible pool, show that fact rather than claiming perfect matches.
- Explicit dislikes block the recording, including a known equivalent copy,
  but never blacklist its artist. Likes, actual completions and short manual
  skips contribute a bounded local preference estimate; old feedback decays.
- A source failure, interrupted open, or decoder failure is not a skip signal.
  A natural end is positive only if the actual listen passed a duration check.
- The algorithm is deterministic for the same candidate snapshot/settings/
  session seed, with a small deterministic tie variation rather than hard
  dependence on a provider ordering or nondeterministic tests.
- Exact ID/known ISRC or conservative matching of actual title + artist +
  duration identifies duplicates *among already eligible references*. Do not
  merge live/remix versions or unknown-artist/unknown-duration records.
  Prefer an existing valid local copy when two references represent one
  recording. This is a queue identity check, not a search for a different
  file or a method to acquire any recording.
- At high diversity, avoid adjacent tracks by an artist while valid
  alternatives remain, spread across configured eligible sources, and use
  softer album/source penalties. Do not force unavailable sources to meet
  a quota.
- Never repeat current, already queued or session-heard recordings. Earlier
  session history is a soft cooldown, not an obstacle to a small offline
  library. Exhaustion stops and offers a new session/import more files.

`recordWaveFeedback` deduplicates event IDs, caps track/artist records, and
keeps bounded metadata fingerprints for intentionally blocked recordings.
Fingerprints exclude media URLs, arbitrary adapter fields, artwork, file
paths and credentials. Use only a stable opaque ID from the local adapter.
Keep the settings and taste profile local by default; do not attach them to
existing cloud-profile sync or telemetry without a separate user decision.

## 5. Integrating a real queue and avoiding stale tasks

The existing app queue remains the source of truth for actual playback and
Player/Queue display. A future adapter should replace auto-wave generation,
not duplicate the transport or make a second player.

1. On the explicit Start action, snapshot the current mode, selected sources,
   current capabilities, and user settings. Allocate a session ID and monotonic
   generation. For Meowave mode, build locally eligible candidates and plan.
   For an authorized provider mode, use only its allowed existing adapter.
   Show an explanatory state if dispatch or planning returns no batch.
2. Keep the actual current track, already queued and heard references separate.
   Mark each auto recommendation as auto; manual Play Next/Add to Queue remain
   manual. Record a playback `started` event from the current real player
   generation after the resource is ready/playing, not from a failed open.
3. When the automatic part drops below a threshold (e.g. 5), request a new
   finite plan. Copy the generation + exact session ID + context identity into
   the request. Before appending, re-check those identifiers, current settings,
   availability, actual queue/current/seen and intentional dislikes. Discard
   a stale result even if the user reselected the same song. A pending
   request's finally handler may clear only its own pending-request token.
4. Retuning/mode switching invalidates the old generation. Do not cut the
   current track or lose manually queued items: rebuild only the upcoming
   automatic entries. A provider failure never flips modes automatically.
5. On explicit skip, update feedback only for the real, selected generation.
   On natural end, use the actual listen progress to distinguish completion
   from failure. Advance consumes the visible queue; an exhausted plan stops,
   with an import/restart choice. Do not loop by falling into a legacy
   random-all-tracks branch.
6. On library removal or a source becoming unavailable, revoke those pending
   entries and recompute from the sources the user actually selected. If a
   selected source is unavailable and Local was explicitly enabled, local
   fallback is honest; otherwise do not silently enable it.

These are app-level acceptance conditions, not yet claims that race-free
integration or official provider playback has been implemented/tested.

## 6. UI requirements (same model on desktop and phone)

- First setting: two mode choices, **Волна Meowave** and **Волна сервисов**.
  Selected state persists across restart.
- Meowave mode: accessible source multi-selection, local count, clear
  availability and metadata-only statuses, Familiar/New and Diversity
  sliders, and optional artist/genre/track seed chips. Render availability
  and count from the real snapshot, never a fictional supported catalog.
- Service mode: only currently authorized radio providers can be selected;
  describe why unavailable. Keep its actual existing provider settings
  separate from Meowave scoring knobs.
- Visible actual next track and reason (e.g. familiar artist, selected
  genre, less-heard local file) where known; an ordinary local pick need
  not pretend advanced semantic recommendation.
- Keep the visual **Вид волны** (white/accent/artwork color and glow) as
  a separate mini sheet. It cannot change mode, source rights, queue, audio
  levels, or the user's saved app theme.
- Missing library: real import action. No eligible source: actionable source
  choice. Exhaustion: stop/restart; do not display a spinner indefinitely.

## 7. Verified at this checkpoint

- Pure TypeScript types: strict no-emit check including unchecked index access.
- `node --test tests/wave-engine.test.mjs`: 15 deterministic tests; synthetic
  metadata only. The independent QA team additionally checked 14 cases
  including alternate-recording cooldown/dislike, malformed candidates,
  source capability conflicts and feedback persistence.
- No service/account/API network, song recordings, or real library records
  were used. This is not a claim of real catalog availability, native APK
  integration, official service authorization or end-to-end queue tests.
