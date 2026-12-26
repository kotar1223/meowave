/**
 * Meowave-owned recommendation core.
 *
 * Pure metadata ranking: this module cannot read a file, contact a provider,
 * open a stream, fetch artwork, inspect an account, or persist user data.
 * Eligibility is supplied by the playback adapter, independently of whether
 * a service has a login or a metadata API. The caller must only supply
 * authorized playback capabilities (e.g. files explicitly imported by the
 * user, or an approved official playback integration).
 */
export type WaveMode = "meowave" | "service";
export type SourceAccess = "local" | "authorized-playback" | "metadata-only" | "unavailable";
export interface WaveSource {
  id: string;
  access: SourceAccess;
  available: boolean;
  enabled: boolean;
  /** True only for a documented, authorized radio/recommendation integration. */
  officialRadio?: boolean;
}
export interface WaveSeed {
  tracks: string[];
  artists: string[];
  genres: string[];
}
export interface WaveSettings {
  version: 1;
  mode: WaveMode;
  sources: string[];
  serviceSource: string | null;
  /** 0 = familiar favorites, 100 = less-heard material. */
  discovery: number;
  /** How strongly to spread artists, albums and available sources. */
  diversity: number;
  seeds: WaveSeed;
}
export interface WaveTrack {
  /** Stable adapter-issued ID; never a download URL, cookie or credential. */
  id: string;
  source: string;
  title?: string;
  artist?: string;
  album?: string;
  genres?: readonly string[];
  duration?: number;
  /** An actual provider-supplied identifier, not guessed from a file name. */
  isrc?: string;
  /** A source adapter's validated per-track playback readiness. */
  ready: boolean;
  favorite?: boolean;
  disliked?: boolean;
}
export interface WaveTaste {
  plays: number;
  completions: number;
  shortSkips: number;
  liked: boolean | null;
  lastPlayed: number;
  lastFeedback: number;
}
export interface WaveFeedback {
  tracks: Record<string, WaveTaste>;
  artists: Record<string, WaveTaste>;
  /** Bounded fingerprints of explicitly disliked recordings. Their actual
   * metadata is enough to recognize another copy even when the disliked
   * source is offline or was removed from the candidate pool. */
  blocked: Record<string, WaveTrack>;
  events: string[];
}
export type FeedbackEvent =
  | { id: string; kind: "started"; at: number; track: WaveTrack }
  | { id: string; kind: "finished" | "skip"; at: number; seconds: number; track: WaveTrack }
  | { id: string; kind: "like" | "unlike" | "dislike" | "clear-dislike"; at: number; track: WaveTrack }
  | { id: string; kind: "error"; at: number; track: WaveTrack };

const MAX_SOURCES = 32, MAX_SEEDS = 24, MAX_TRACK_FEEDBACK = 1600;
const MAX_ARTIST_FEEDBACK = 500, MAX_BLOCKED_RECORDINGS = 500, MAX_EVENTS = 384;
const DAY = 86_400_000;
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const finite = (n: unknown, fallback: number) =>
  typeof n === "number" && Number.isFinite(n) ? n : fallback;
const cleanId = (v: unknown) => typeof v === "string" ? v.trim().slice(0, 192) : "";
const list = (v: unknown, max: number): string[] =>
  Array.isArray(v) ? Array.from(new Set(v.map(cleanId).filter(Boolean))).slice(0, max) : [];
const dict = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {};
export function normalizeWaveSettings(input: unknown): WaveSettings {
  const x = dict(input), seeds = dict(x.seeds);
  return {
    version: 1,
    mode: x.mode === "service" ? "service" : "meowave",
    // The safe default is the user's imported media. An explicitly empty
    // selection remains empty; it is not interpreted as "enable everything".
    sources: Array.isArray(x.sources) ? list(x.sources, MAX_SOURCES) : ["local"],
    serviceSource: cleanId(x.serviceSource) || null,
    discovery: Math.round(clamp(finite(x.discovery, 48), 0, 100)),
    diversity: Math.round(clamp(finite(x.diversity, 70), 0, 100)),
    seeds: {
      tracks: list(seeds.tracks, MAX_SEEDS),
      artists: list(seeds.artists, MAX_SEEDS),
      genres: list(seeds.genres, MAX_SEEDS),
    },
  };
}
/** Local storage adapter can use these helpers without leaking a session. */
export function readWaveSettings(saved: string | null | undefined): WaveSettings {
  try { return normalizeWaveSettings(saved ? JSON.parse(saved) : null); }
  catch { return normalizeWaveSettings(null); }
}
export function serializeWaveSettings(settings: WaveSettings): string {
  return JSON.stringify(normalizeWaveSettings(settings));
}

export function trackKey(track: WaveTrack): string {
  return JSON.stringify([track.source, track.id]);
}
export function normalizeText(v: unknown): string {
  return typeof v === "string"
    ? v.normalize("NFKD").toLowerCase().replace(/\p{M}/gu, "")
      .replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ")
    : "";
}
function artistOf(t: WaveTrack): string { return normalizeText(t.artist); }
function albumOf(t: WaveTrack): string { return normalizeText(t.album); }
function normDuration(t: WaveTrack): number {
  return t.duration && Number.isFinite(t.duration) && t.duration > 0 ? t.duration : 0;
}
function normIsrc(t: WaveTrack): string {
  const v = typeof t.isrc === "string" ? t.isrc.toUpperCase().replace(/[\s-]/g, "") : "";
  return /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(v) ? v : "";
}
export function sameRecording(a: WaveTrack, b: WaveTrack): boolean {
  if (trackKey(a) === trackKey(b)) return true;
  const ia = normIsrc(a), ib = normIsrc(b);
  if (ia && ib) return ia === ib;
  // Do not merge unrelated files merely because they share a title, an
  // unknown artist, or an approximate length. Preserve explicit version
  // words (live/remix/remaster) rather than silently swapping recordings.
  const title = normalizeText(a.title), artist = artistOf(a);
  const da = normDuration(a), db = normDuration(b);
  return !!title && !!artist && title === normalizeText(b.title) &&
    artist === artistOf(b) && da > 0 && db > 0 &&
    Math.abs(da - db) <= Math.min(4, Math.max(1, Math.max(da, db) * .02));
}
function metaKey(t: WaveTrack): string {
  const title = normalizeText(t.title), artist = artistOf(t);
  return title && artist && normDuration(t) ? JSON.stringify([title, artist]) : "";
}
export class RecordingIndex {
  private exact = new Set<string>();
  private ids = new Map<string, WaveTrack[]>();
  private meta = new Map<string, WaveTrack[]>();
  contains(t: WaveTrack): boolean {
    if (this.exact.has(trackKey(t))) return true;
    const isrc = normIsrc(t);
    if (isrc && this.ids.has(isrc)) return true;
    const m = metaKey(t);
    return !!m && !!this.meta.get(m)?.some(x => sameRecording(x, t));
  }
  add(t: WaveTrack): void {
    this.exact.add(trackKey(t));
    const i = normIsrc(t), m = metaKey(t);
    if (i) this.ids.set(i, [...(this.ids.get(i) || []), t]);
    if (m) this.meta.set(m, [...(this.meta.get(m) || []), t]);
  }
}
function emptyTaste(): WaveTaste {
  return { plays: 0, completions: 0, shortSkips: 0, liked: null, lastPlayed: 0, lastFeedback: 0 };
}
export function emptyWaveFeedback(): WaveFeedback {
  return { tracks: Object.create(null) as Record<string, WaveTaste>,
    artists: Object.create(null) as Record<string, WaveTaste>, blocked: Object.create(null) as Record<string, WaveTrack>, events: [] };
}
function normalizeTaste(value: unknown): WaveTaste {
  const x = dict(value), nonnegative = (n: unknown, max = 10_000) => clamp(finite(n, 0), 0, max);
  return {
    plays: nonnegative(x.plays), completions: nonnegative(x.completions), shortSkips: nonnegative(x.shortSkips),
    liked: typeof x.liked === "boolean" ? x.liked : null,
    lastPlayed: nonnegative(x.lastPlayed, Number.MAX_SAFE_INTEGER),
    lastFeedback: nonnegative(x.lastFeedback, Number.MAX_SAFE_INTEGER),
  };
}
function boundedRecord(v: unknown, max: number): Record<string, WaveTaste> {
  const out = Object.create(null) as Record<string, WaveTaste>;
  const entries = Object.entries(dict(v)).filter(([k]) => k && k.length <= 420)
    .map(([k, x]) => [k, normalizeTaste(x)] as const)
    .sort((a, b) => b[1].lastFeedback - a[1].lastFeedback || a[0].localeCompare(b[0]));
  for (const [k, x] of entries.slice(0, max)) out[k] = x;
  return out;
}
function fingerprint(t: WaveTrack): WaveTrack {
  // No URLs, file paths, tokens, artwork, arbitrary adapter fields or audio
  // are copied into the feedback state.
  const text = (v: unknown) => typeof v === "string" ? v.slice(0, 320) : "";
  return { id: t.id, source: t.source, title: text(t.title), artist: text(t.artist),
    duration: normDuration(t), isrc: normIsrc(t), ready: false };
}
export function normalizeWaveFeedback(v: unknown): WaveFeedback {
  const x = dict(v), tracks = boundedRecord(x.tracks, MAX_TRACK_FEEDBACK);
  const blocked = Object.create(null) as Record<string, WaveTrack>;
  const refs = Object.entries(dict(x.blocked)).filter(([k, t]) =>
    validTrack(t) && trackKey(t) === k && tracks[k]?.liked === false)
    .sort((a, b) => (tracks[b[0]]?.lastFeedback || 0) - (tracks[a[0]]?.lastFeedback || 0));
  for (const [k, t] of refs.slice(0, MAX_BLOCKED_RECORDINGS)) if (validTrack(t)) blocked[k] = fingerprint(t);
  return { tracks, artists: boundedRecord(x.artists, MAX_ARTIST_FEEDBACK), blocked,
    events: list(x.events, 10_000).slice(-MAX_EVENTS) };
}
export function readWaveFeedback(saved: string | null | undefined): WaveFeedback {
  try { return normalizeWaveFeedback(saved ? JSON.parse(saved) : null); }
  catch { return emptyWaveFeedback(); }
}
export function serializeWaveFeedback(state: WaveFeedback): string {
  return JSON.stringify(normalizeWaveFeedback(state));
}
/** Only explicit user feedback and verified listens train tastes. Decoder /
 * connection errors are not intentional skips. Duplicate event IDs (e.g.
 * a repeated player callback) cannot train the profile twice. */
export function recordWaveFeedback(previous: WaveFeedback, event: FeedbackEvent): WaveFeedback {
  if (!event || event.kind === "error" || !validTrack(event.track) || !Number.isFinite(event.at)) return previous;
  const id = cleanId(event.id), state = normalizeWaveFeedback(previous);
  if (!id || state.events.includes(id)) return previous;
  state.events.push(id); state.events = state.events.slice(-MAX_EVENTS);
  const key = trackKey(event.track), artist = artistOf(event.track);
  const at = Math.max(0, event.at);
  const update = (old: WaveTaste | undefined, isArtist: boolean): WaveTaste => {
    const v = { ...(old || emptyTaste()) };
    v.lastFeedback = Math.max(v.lastFeedback, at);
    if (event.kind === "started") { v.plays++; v.lastPlayed = Math.max(at, v.lastPlayed); }
    else if (event.kind === "finished") {
      const d = normDuration(event.track);
      // A broken stream reporting ended at 0:02 is not a completion.
      if (event.seconds >= (d ? d * .8 : 30)) v.completions++;
    } else if (event.kind === "skip") {
      const d = normDuration(event.track);
      if (event.seconds >= 0 && event.seconds < (d ? Math.min(30, d * .45) : 30)) v.shortSkips++;
    } else if (!isArtist) {
      // Disliking a track must not blacklist every track by its artist.
      if (event.kind === "like") v.liked = true;
      if (event.kind === "dislike") v.liked = false;
      if (event.kind === "unlike" && v.liked === true) v.liked = null;
      if (event.kind === "clear-dislike" && v.liked === false) v.liked = null;
    }
    return v;
  };
  state.tracks[key] = update(state.tracks[key], false);
  if (state.tracks[key]!.liked === false && event.kind === "dislike") state.blocked[key] = fingerprint(event.track);
  else if (state.tracks[key]!.liked !== false) delete state.blocked[key];
  if (artist && ["started", "finished", "skip"].includes(event.kind)) {
    state.artists[artist] = update(state.artists[artist], true);
  }
  return normalizeWaveFeedback(state);
}

export type WaveDispatch =
  | { kind: "meowave"; sources: string[] }
  | { kind: "service"; source: string }
  | { kind: "unavailable"; reason: "no-sources-selected" | "no-playable-sources" | "service-not-selected" | "service-unavailable" };
function canPlay(x: WaveSource): boolean {
  return x.enabled === true && x.available === true &&
    (x.access === "local" || x.access === "authorized-playback");
}
function sourceCatalog(sources: readonly WaveSource[]): Map<string, WaveSource> {
  const values = new Map<string, WaveSource>(), ambiguous = new Set<string>();
  for (const source of sources) {
    if (!source || !source.id || ambiguous.has(source.id)) continue;
    if (values.has(source.id)) { values.delete(source.id); ambiguous.add(source.id); continue; }
    values.set(source.id, source);
  }
  return values;
}
/** Mode selection doesn't coerce a provider-radio failure into the local
 * recommender, nor interpret metadata / connected-account status as a stream. */
export function resolveWaveDispatch(settings: WaveSettings, sources: readonly WaveSource[]): WaveDispatch {
  const cfg = normalizeWaveSettings(settings);
  const catalog = sourceCatalog(sources);
  if (cfg.mode === "service") {
    if (!cfg.serviceSource) return { kind: "unavailable", reason: "service-not-selected" };
    const source = catalog.get(cfg.serviceSource);
    return source && canPlay(source) && source.access === "authorized-playback" && source.officialRadio === true
      ? { kind: "service", source: source.id } : { kind: "unavailable", reason: "service-unavailable" };
  }
  if (!cfg.sources.length) return { kind: "unavailable", reason: "no-sources-selected" };
  const playable = cfg.sources.filter(id => { const x = catalog.get(id); return x && canPlay(x); });
  return playable.length ? { kind: "meowave", sources: playable } : { kind: "unavailable", reason: "no-playable-sources" };
}

export interface WavePlanInput {
  settings: WaveSettings;
  sources: readonly WaveSource[];
  candidates: readonly WaveTrack[];
  /** Explicit playback session references. The caller includes the actual
   * current track, already queued tracks, and tracks played this session. */
  seen?: readonly WaveTrack[];
  current?: WaveTrack | null;
  /** Least recent -> most recent, for softer cross-session cooldown. */
  recentlyPlayed?: readonly WaveTrack[];
  /** Authorized metadata signals, never direct playback entries. */
  favoriteMetadata?: readonly WaveTrack[];
  feedback?: WaveFeedback;
  count?: number;
  now?: number;
  sessionSeed?: string;
}
export interface WavePlan<T extends WaveTrack = WaveTrack> {
  tracks: T[];
  reason: "ok" | "partial" | "exhausted" | "no-eligible-tracks" | "no-sources-selected" | "no-playable-sources" | "service-mode";
  eligible: number;
  counts: Record<string, number>;
  filtered: { invalid: number; unavailable: number; disliked: number; seen: number; duplicate: number };
}
function hash01(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  h ^= h >>> 16; h = Math.imul(h, 0x7feb352d); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}
function preference(taste: WaveTaste | undefined, now: number): number {
  if (!taste) return 0;
  // Old skips gently lose influence; a deliberate dislike remains a
  // hard exclusion until the user clears it.
  const age = Math.max(0, now - taste.lastFeedback);
  const fade = .25 + .75 * Math.exp(-age / (60 * DAY));
  const evidence = Math.max(1, Math.sqrt(taste.plays + taste.completions + taste.shortSkips));
  return clamp((taste.completions * .72 - taste.shortSkips * 1.15) / evidence, -1.6, 1.5) * fade;
}
function validTrack(value: unknown): value is WaveTrack {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const t = value as Partial<WaveTrack>;
  return typeof t.id === "string" && !!t.id.trim() && t.id.length <= 192 &&
    typeof t.source === "string" && !!t.source.trim() && t.source.length <= 192;
}
export function planMeowave<T extends WaveTrack>(input: Omit<WavePlanInput, "candidates"> & { candidates: readonly T[] }): WavePlan<T> {
  const cfg = normalizeWaveSettings(input.settings), count = Math.round(clamp(finite(input.count, 25), 1, 100));
  const now = Math.max(0, finite(input.now, Date.now()));
  const feedback = normalizeWaveFeedback(input.feedback);
  const result: WavePlan<T> = { tracks: [], reason: "no-eligible-tracks", eligible: 0, counts: Object.create(null) as Record<string, number>,
    filtered: { invalid: 0, unavailable: 0, disliked: 0, seen: 0, duplicate: 0 } };
  if (cfg.mode !== "meowave") { result.reason = "service-mode"; return result; }
  const dispatch = resolveWaveDispatch(cfg, input.sources);
  if (dispatch.kind !== "meowave") {
    result.reason = !cfg.sources.length ? "no-sources-selected" : "no-playable-sources"; return result;
  }
  const allowed = new Set(dispatch.sources), sourceById = sourceCatalog(input.sources);
  const sessionSeen = new RecordingIndex();
  for (const t of input.seen || []) if (validTrack(t)) sessionSeen.add(t);
  if (input.current && validTrack(input.current)) sessionSeen.add(input.current);
  const recent = new RecordingIndex(), blocked = new RecordingIndex();
  for (const t of (input.recentlyPlayed || []).filter(validTrack).slice(-20)) recent.add(t);
  for (const t of Object.values(feedback.blocked)) blocked.add(t);
  // A local favorites/dislikes registry may already contain an intentional
  // dislike even before this new recommender records its first event.
  for (const t of [...input.candidates, ...(input.seen || []), ...(input.recentlyPlayed || []),
    ...(input.favoriteMetadata || []), ...(input.current ? [input.current] : [])]) {
    if (validTrack(t) && (t.disliked === true || feedback.tracks[trackKey(t)]?.liked === false)) blocked.add(t);
  }
  const artistSeeds = new Set(cfg.seeds.artists.map(normalizeText).filter(Boolean));
  const genreSeeds = new Set(cfg.seeds.genres.map(normalizeText).filter(Boolean));
  const trackSeeds = new Set(cfg.seeds.tracks);
  const favored = new RecordingIndex(), favoredArtists = new Set<string>();
  for (const t of input.favoriteMetadata || []) {
    if (!validTrack(t)) continue;
    favored.add(t);
    const a = artistOf(t); if (a) favoredArtists.add(a);
  }
  const discovery = cfg.discovery / 100, diversity = cfg.diversity / 100;
  const sessionSeed = input.sessionSeed || "meowave";
  const pool: Array<{ t: T; score: number; a: string; album: string }> = [];
  for (const t of input.candidates) {
    if (!validTrack(t)) { result.filtered.invalid++; continue; }
    if (!allowed.has(t.source) || t.ready !== true) { result.filtered.unavailable++; continue; }
    const key = trackKey(t), a = artistOf(t), album = albumOf(t);
    const stat = feedback.tracks[key], astat = a ? feedback.artists[a] : undefined;
    if (t.disliked === true || stat?.liked === false || blocked.contains(t)) { result.filtered.disliked++; continue; }
    if (sessionSeen.contains(t)) { result.filtered.seen++; continue; }
    const isFav = t.favorite === true || stat?.liked === true || favored.contains(t);
    const known = clamp((stat?.plays ? .45 + .12 * Math.log2(stat.plays + 1) : 0) + (isFav ? .65 : 0), 0, 1);
    const familiarVsNew = (1 - discovery) * known * 1.9 + discovery * (1 - known) * 2.1;
    const relevance =
      (trackSeeds.has(key) ? 2.5 : 0) +
      (a && artistSeeds.has(a) ? 1.6 : 0) +
      (Array.isArray(t.genres) && t.genres.some(g => genreSeeds.has(normalizeText(g))) ? 1.15 : 0);
    const affinity = preference(stat, now) * .64 + preference(astat, now) * .35 +
      (isFav ? .34 : 0) + (favoredArtists.has(a) ? .21 : 0);
    // Previous sessions are a soft cooldown, not a ban on the library.
    const cooldown = recent.contains(t) ? (.36 + .64 * discovery) : 0;
    const score = familiarVsNew + relevance + affinity - cooldown + hash01(sessionSeed + ":" + key) * .16;
    pool.push({ t, a, album, score });
  }
  // Prefer locally available recording copies over authorized remote copies,
  // without conflating different versions. Exact same score is stable.
  const copies = new RecordingIndex();
  const local = (x: typeof pool[number]) => sourceById.get(x.t.source)?.access === "local" ? 1 : 0;
  pool.sort((a, b) => local(b) - local(a) || b.score - a.score || trackKey(a.t).localeCompare(trackKey(b.t)));
  const unique = pool.filter(x => {
    if (copies.contains(x.t)) { result.filtered.duplicate++; return false; }
    copies.add(x.t); return true;
  });
  result.eligible = unique.length;
  if (!unique.length) {
    result.reason = result.filtered.seen > 0 ? "exhausted" : "no-eligible-tracks";
    return result;
  }
  const rest = unique.slice(), prev = [...(input.seen || []).filter(validTrack).slice(-5)];
  if (validTrack(input.current) && (!prev.length || trackKey(prev[prev.length - 1]!) !== trackKey(input.current))) {
    prev.push(input.current);
  }
  const artistCount = new Map<string, number>(), sourceCount = new Map<string, number>(), albumCount = new Map<string, number>();
  for (const t of prev) {
    const a = artistOf(t), al = albumOf(t);
    if (a) artistCount.set(a, (artistCount.get(a) || 0) + 1);
    if (al) albumCount.set(al, (albumCount.get(al) || 0) + 1);
    sourceCount.set(t.source, (sourceCount.get(t.source) || 0) + 1);
  }
  while (rest.length && result.tracks.length < count) {
    const last = result.tracks[result.tracks.length - 1] || prev[prev.length - 1];
    let best = -1, bestScore = -Infinity;
    // At higher diversity, avoid adjacent tracks by one artist when another
    // artist remains. Never drop the last eligible track simply to diversify.
    const alternateArtist = diversity >= .62 && !!last && !!artistOf(last) &&
      rest.some(x => !!x.a && x.a !== artistOf(last));
    for (let i = 0; i < rest.length; i++) {
      const x = rest[i]!;
      if (alternateArtist && x.a === artistOf(last!)) continue;
      const repeatArtist = x.a ? (artistCount.get(x.a) || 0) * .47 : 0;
      const repeatAlbum = x.album ? (albumCount.get(x.album) || 0) * .18 : 0;
      const repeatSource = (sourceCount.get(x.t.source) || 0) * .19;
      const consecutive = last && last.source === x.t.source ? .45 : 0;
      const rank = x.score - diversity * (repeatArtist + repeatAlbum + repeatSource + consecutive);
      if (rank > bestScore) { bestScore = rank; best = i; }
    }
    if (best < 0) best = 0;
    const x = rest.splice(best, 1)[0]!;
    result.tracks.push(x.t);
    result.counts[x.t.source] = (result.counts[x.t.source] || 0) + 1;
    if (x.a) artistCount.set(x.a, (artistCount.get(x.a) || 0) + 1);
    if (x.album) albumCount.set(x.album, (albumCount.get(x.album) || 0) + 1);
    sourceCount.set(x.t.source, (sourceCount.get(x.t.source) || 0) + 1);
  }
  result.reason = result.tracks.length === count ? "ok" : "partial";
  return result;
}

/* Device-local personal collections: saved metadata never confers playback. */
export const COLLECTION_IDS = ["repeat","rediscover","taste","discover"] as const;
export type CollectionId = typeof COLLECTION_IDS[number];
export interface CollectionTrack extends WaveTrack { lastSelected?: number }
export interface Collection<T extends CollectionTrack> {
 id: CollectionId; playable: T[]; metadata: T[];
}
const LIMIT=24;
export function makePersonalCollections<T extends CollectionTrack>(entries: readonly T[], sources: readonly WaveSource[],
 feedback: WaveFeedback, now: number): Collection<T>[] {
 // Favor and history signals are supplied before the bounded general library.
 // No remote query, no random midnight churn or implicit playback capability.
 const pool=entries.slice(0,2000).filter(t=>t.id && t.source);
 const known=new RecordingIndex(), favorites=new RecordingIndex(), blocked=new RecordingIndex();
 const evidence=pool.filter(x=>x.favorite || x.lastSelected || feedback.tracks[trackKey(x)]?.plays);
 for(const x of evidence)known.add(x);
 for(const x of pool)if(x.favorite || feedback.tracks[trackKey(x)]?.liked===true)favorites.add(x);
 for(const x of pool)if(x.disliked || feedback.tracks[trackKey(x)]?.liked===false)blocked.add(x);
 for(const x of Object.values(feedback.blocked))blocked.add(x);
 const familiarArtists=new Set(evidence.map(x=>normalizeText(x.artist)).filter(Boolean));
 const suggestedArtists=new Set([...familiarArtists,...Object.entries(feedback.artists).filter(([,v])=>v.completions>0).map(([k])=>k)]);
 // Prefer any verified playable copy of a known recording, including when
 // the saved favorite came from a metadata-only provider.
 const available=pool.filter(x=>!blocked.contains(x));
 const definitions: [CollectionId,(x:T)=>boolean,number][] = [
  ["repeat",x=>favorites.contains(x)||(feedback.tracks[trackKey(x)]?.plays||0)>=2,10],
  ["rediscover",x=>{const at=Math.max(x.lastSelected||0,feedback.tracks[trackKey(x)]?.lastPlayed||0);return at>0&&now-at>=7*DAY},25],
  ["taste",x=>!known.contains(x)&&!favorites.contains(x)&&suggestedArtists.has(normalizeText(x.artist)),76],
  ["discover",x=>!known.contains(x)&&!favorites.contains(x),100],
 ];
 // Explicitly resolve each playable subset through Wave's same capability,
 // duplicate-recording and diversity gate. This is separate from the Wave
 // opt-in/settings: the user must open and explicitly play a collection.
 const settings=normalizeWaveSettings({mode:"meowave",sources:sources.map(x=>x.id),diversity:82});
 return definitions.flatMap(([id,select,discovery])=>{
  const selected=available.filter(select);
  const playable=planMeowave({settings:{...settings,discovery},sources,candidates:selected,
   feedback,favoriteMetadata:evidence.filter(x=>x.favorite),count:LIMIT,now,sessionSeed:"collection:"+id}).tracks;
  const seen=new RecordingIndex();for(const t of playable)seen.add(t);
  const counts=new Map<string,number>(), metadata:T[]=[];
  // Only saved recordings. Never promote unverified external tracks into a
  // playable list, even if they advertise ready=true or a connection flag.
  const sorted=selected.slice().sort((a,b)=>
   Number(!!b.favorite)-Number(!!a.favorite)||(b.lastSelected||0)-(a.lastSelected||0)||trackKey(a).localeCompare(trackKey(b)));
  // A playable candidate outside the bounded list is not mislabeled as
  // metadata. For unverified sources, permit a browse-only text row.
  const sourceMap=new Map<string,WaveSource>();
  const ambiguous=new Set<string>();
  for(const s of sources){if(sourceMap.has(s.id))ambiguous.add(s.id);sourceMap.set(s.id,s)}
  const isPlayable=(x:T)=>{const s=sourceMap.get(x.source);return !ambiguous.has(x.source)&&x.ready===true&&s?.available===true&&s.enabled===true&&(s.access==="local"||s.access==="authorized-playback")};
  const rest=sorted.filter(x=>!isPlayable(x));
  while(rest.length&&playable.length+metadata.length<LIMIT){
   // Deterministic breadth across artists, then saved recency/identity.
   let idx=0,best=Infinity;
   for(let i=0;i<rest.length;i++){
    const n=counts.get(normalizeText(rest[i]!.artist))||0;
    if(n<best){idx=i;best=n;if(!n)break}
   }
   const x=rest.splice(idx,1)[0]!;if(seen.contains(x))continue;
   seen.add(x);metadata.push(x);
   const a=normalizeText(x.artist);counts.set(a,(counts.get(a)||0)+1);
  }
  return playable.length||metadata.length?[{id,playable,metadata}]:[];
 });
}
