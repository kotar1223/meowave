/**
 * Focus desktop listening strip. Real app state and actions are injected by
 * the legacy/native bridge; this React island does not own playback, load
 * music, poll providers, or read the audio frame clock.
 *
 * The bridge's immutable snapshot identity changes only for meaningful UI
 * state changes (metadata, queue, playing/paused, and route visibility).
 */
import { memo, useState, useSyncExternalStore } from "react";

export interface FocusTrack {
  /** Stable queue occurrence identifier for playQueued; current may be trackKey. */
  readonly key: string;
  readonly id: string | number;
  readonly source: string;
  readonly title: string;
  readonly artist: string;
  /** Already available/app-owned artwork URL, not a discovery/fetch request. */
  readonly art: string | null;
  readonly favorite: boolean;
  /** Playback duration in seconds; zero/invalid means unknown. */
  readonly duration: number;
}

export interface DesktopNowPlayingSnapshot {
  readonly current: FocusTrack | null;
  readonly upcoming: readonly FocusTrack[];
  readonly playing: boolean;
  readonly canShow: boolean;
  readonly sourceLabel: string;
  readonly language?: string;
}

export interface DesktopNowPlayingActions {
  readonly openPlayer: () => void;
  readonly openQueue: () => void;
  readonly playQueued: (key: string) => void;
  readonly toggleFavorite: () => void;
  readonly importFiles: () => void;
}

export type DesktopNowPlayingProps = DesktopNowPlayingSnapshot & DesktopNowPlayingActions;

export interface FocusPlayerBridge extends DesktopNowPlayingActions {
  snapshot(): DesktopNowPlayingSnapshot;
}

type Locale = "ru" | "en";
const strings = {
  ru: {
    now: "Сейчас играет",
    openPlayer: "Открыть плеер",
    next: "Дальше",
    queue: "Очередь",
    emptyTitle: "Здесь будет ваша музыка",
    emptyBody: "Добавьте свои аудиофайлы и выберите трек.",
    import: "Добавить файлы",
    emptyQueue: "В очереди пока нет треков",
    unknown: "Без названия",
    unknownArtist: "Неизвестный артист",
    favorite: "В избранное",
    unfavorite: "Убрать из избранного",
    paused: "На паузе",
    local: "На устройстве",
    playTrack: "Играть",
    more: "Вся очередь",
  },
  en: {
    now: "Now playing",
    openPlayer: "Open player",
    next: "Up next",
    queue: "Queue",
    emptyTitle: "Your music goes here",
    emptyBody: "Add your audio files and choose a track.",
    import: "Add files",
    emptyQueue: "No tracks in the queue yet",
    unknown: "Untitled track",
    unknownArtist: "Unknown artist",
    favorite: "Add to favorites",
    unfavorite: "Remove from favorites",
    paused: "Paused",
    local: "On device",
    playTrack: "Play",
    more: "View queue",
  },
} as const;

const EMPTY_QUEUE: readonly FocusTrack[] = Object.freeze([]);
const UNAVAILABLE: DesktopNowPlayingSnapshot = Object.freeze({
  current: null,
  upcoming: EMPTY_QUEUE,
  playing: false,
  canShow: false,
  sourceLabel: "",
});
const MAX_PREVIEW_TRACKS = 4;
const PLAYER_EVENT = "mw:focus-player";

function localeOf(lang?: string): Locale {
  return lang?.toLowerCase().startsWith("ru") ? "ru" : "en";
}

function durationText(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "";
  const whole = Math.floor(seconds);
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const rest = String(whole % 60).padStart(2, "0");
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, "0")}:${rest}`;
  return `${minutes}:${rest}`;
}

/**
 * The mini queue must not turn into a secondary artwork downloader. Remote
 * artwork in the *currently* displayed song is already rendered by the
 * engine; use that same URL. Upcoming tracks use only local, embedded or
 * app-internal artwork and otherwise a neutral placeholder.
 */
function artworkURL(value: string | null | undefined, current: boolean): string | null {
  const url = value?.trim();
  if (!url || /[\u0000-\u001f]/.test(url)) return null;
  if (/^data:image\/(?:png|jpe?g|webp|gif|bmp|avif|svg\+xml);/i.test(url)) return url;
  if (/^(?:blob:|asset:|tauri:|file:)/i.test(url)) return url;
  if (/^https?:\/\/(?:127\.0\.0\.1|localhost|asset\.localhost|tauri\.localhost)(?::\d+)?(?:\/|$)/i.test(url)) return url;
  if (/^(?:\.\.?\/|\/)(?!\/)/.test(url)) return url;
  // Already displayed cover only. Never fetch a remote cover for queue preview.
  if (current && /^https?:\/\//i.test(url)) return url;
  return null;
}

function SymbolIcon({ name, filled = false }: { readonly name: string; readonly filled?: boolean }) {
  return <span aria-hidden="true" className={`material-symbols-rounded${filled ? " filled" : ""}`}>{name}</span>;
}

/** Fallback survives a stale relay/blob URL and never re-requests a failed image.
 * Keyed to the actual URL so a later track can show its own image normally. */
function ArtworkImage({ url }: { readonly url: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <SymbolIcon name="music_note" />;
  return <img className="focus-side-art-img" src={url} alt="" draggable={false} decoding="async" onError={() => setFailed(true)} />;
}

function Artwork({ track, current = false }: { readonly track: FocusTrack; readonly current?: boolean }) {
  const url = artworkURL(track.art, current);
  return (
    <span className="focus-side-art" aria-hidden="true">
      {url ? <ArtworkImage key={url} url={url} /> : <SymbolIcon name="music_note" />}
    </span>
  );
}

function isLocal(track: FocusTrack): boolean {
  return track.source.toLowerCase() === "local";
}

function clean(value: string | null | undefined, fallback: string): string {
  const result = value?.trim();
  return result || fallback;
}

export const DesktopNowPlaying = memo(function DesktopNowPlaying(props: DesktopNowPlayingProps) {
  const { current, upcoming, playing, canShow, sourceLabel, openPlayer, openQueue,
    playQueued, toggleFavorite, importFiles } = props;

  if (!canShow) return null;
  const l = strings[localeOf(props.language)];
  const nowTitle = current ? clean(current.title, l.unknown) : l.emptyTitle;
  const nowArtist = current ? clean(current.artist, l.unknownArtist) : "";
  const visibleSource = current
    ? clean(sourceLabel, isLocal(current) ? l.local : "")
    : "";
  const preview = upcoming.slice(0, MAX_PREVIEW_TRACKS);

  return (
    <section className="focus-side-content" data-current={String(!!current)} aria-labelledby="focus-side-now-title">
      <div className="focus-side-head">
        <h2 id="focus-side-now-title">{l.now}</h2>
        {current && (
          <button type="button" className="focus-side-expand" aria-label={l.openPlayer} title={l.openPlayer} onClick={openPlayer}>
            <SymbolIcon name="open_in_full" />
          </button>
        )}
      </div>
      {current ? (
        <>
          <button className="focus-side-cover" type="button" onClick={openPlayer} aria-label={`${l.openPlayer}: ${nowTitle}`}>
            <Artwork key={current.key} track={current} current />
          </button>
          <div className="focus-side-meta">
            <div className="focus-side-current-copy">
              <strong title={nowTitle}>{nowTitle}</strong>
              <p title={nowArtist}>{nowArtist}</p>
            </div>
            <button type="button" className="focus-side-like"
              aria-pressed={current.favorite} aria-label={current.favorite ? l.unfavorite : l.favorite}
              title={current.favorite ? l.unfavorite : l.favorite} onClick={toggleFavorite}>
              <SymbolIcon name="favorite" filled={current.favorite} />
            </button>
          </div>
          <div className="focus-side-source">
            {visibleSource && <><SymbolIcon name={isLocal(current) ? "folder_open" : "music_note"} /><span>{visibleSource}</span></>}
            {!playing && <span className="focus-side-paused">{l.paused}</span>}
          </div>
        </>
      ) : (
        <div className="focus-side-empty">
          <span className="focus-side-empty-mark"><SymbolIcon name="music_note" /></span>
          <strong>{l.emptyTitle}</strong>
          <p>{l.emptyBody}</p>
          <button type="button" className="focus-side-import" onClick={importFiles}>
            <SymbolIcon name="add" /> {l.import}
          </button>
        </div>
      )}

      <div className="focus-side-separator" />
      <div className="focus-side-head focus-side-queue-head">
        <h2>{l.next}</h2>
        {(current || upcoming.length > 0) && (
          <button type="button" className="focus-side-open-queue" aria-label={l.queue} onClick={openQueue}>
            <SymbolIcon name="queue_music" /> <span>{l.queue}</span>
          </button>
        )}
      </div>
      {preview.length > 0 ? (
        <div className="focus-side-queue" aria-label={l.queue}>
          {preview.map((track, idx) => {
            const title = clean(track.title, l.unknown);
            const artist = clean(track.artist, l.unknownArtist);
            const duration = durationText(track.duration);
            return (
              <button key={`${track.key}:${idx}`} type="button" className="focus-side-row"
                title={`${l.playTrack}: ${title}`}
                aria-label={`${l.playTrack}: ${title} — ${artist}`}
                onClick={() => playQueued(track.key)}>
                <Artwork track={track} />
                <span className="focus-side-row-meta">
                  <b title={title}>{title}</b>
                  <small title={artist}>{artist}</small>
                </span>
                {duration && <span className="focus-side-duration">{duration}</span>}
              </button>
            );
          })}
          {upcoming.length > preview.length && (
            <button type="button" className="focus-side-more" onClick={openQueue}>
              {l.more} <SymbolIcon name="chevron_right" />
            </button>
          )}
        </div>
      ) : <p className="focus-side-empty-queue">{l.emptyQueue}</p>}
    </section>
  );
});

function getBridge(): FocusPlayerBridge | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as Window & { MWFocusPlayer?: FocusPlayerBridge }).MWFocusPlayer;
}

function readSnapshot(): DesktopNowPlayingSnapshot {
  const bridge = getBridge();
  if (!bridge) return UNAVAILABLE;
  try {
    return bridge.snapshot() || UNAVAILABLE;
  } catch {
    // Bridge may still be booting; never invent playback details or poll.
    return UNAVAILABLE;
  }
}

function subscribePlayer(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(PLAYER_EVENT, listener);
  // A separately booted bridge may notify readiness before the first track.
  window.addEventListener("mw:focus-player-ready", listener);
  return () => {
    window.removeEventListener(PLAYER_EVENT, listener);
    window.removeEventListener("mw:focus-player-ready", listener);
  };
}

function readLanguage(): string {
  return typeof document === "undefined" ? "en" : document.documentElement.lang || "en";
}
function subscribeLanguage(listener: () => void): () => void {
  if (typeof document === "undefined" || typeof MutationObserver === "undefined") return () => {};
  const observer = new MutationObserver(listener);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
  return () => observer.disconnect();
}

// Stable callback identity avoids rerendering this island from an unrelated
// portal parent. Read the *latest* bridge on each actual user action.
const actions: DesktopNowPlayingActions = {
  openPlayer: () => getBridge()?.openPlayer(),
  openQueue: () => getBridge()?.openQueue(),
  playQueued: key => getBridge()?.playQueued(key),
  toggleFavorite: () => getBridge()?.toggleFavorite(),
  importFiles: () => getBridge()?.importFiles(),
};

/**
 * Mount via the Focus shell's portal into the actual #focus-desktop-aside
 * immediately after .main > .views. CSS handles breakpoint / reserve space.
 * It remains null until backend visibility says yes, not a fabricated player.
 */
export function DesktopNowPlayingIsland() {
  const snapshot = useSyncExternalStore(subscribePlayer, readSnapshot, () => UNAVAILABLE);
  const language = useSyncExternalStore(subscribeLanguage, readLanguage, () => "en");
  return <DesktopNowPlaying {...snapshot} {...actions} language={snapshot.language || language} />;
}
