//! Local audio files.
//!
//! The webview cannot read arbitrary disk paths, and Tauri's asset protocol
//! would need every folder whitelisted up front. So local tracks travel the
//! same road as the streaming services: the frontend gets
//! `/stream/local/<id>` from the proxy and never sees a path.
//!
//! Metadata comes from the file name rather than ID3 tags — one less
//! dependency, and "Artist - Title.mp3" covers the overwhelming majority of
//! real libraries. Anything unparseable keeps the bare file name as its title.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::Serialize;

/// id -> absolute path. Rebuilt from the frontend's saved list on every start,
/// so ids must be stable across runs: they're derived from the path itself.
static FILES: Mutex<Option<HashMap<String, PathBuf>>> = Mutex::new(None);

pub const EXTENSIONS: &[&str] = &[
    "mp3", "flac", "wav", "ogg", "oga", "m4a", "aac", "opus", "webm",
];

#[derive(Serialize, Clone)]
pub struct LocalTrack {
    pub id: String,
    /// Always "local" — the frontend treats it as one more service.
    pub s: String,
    pub t: String,
    pub a: String,
    pub al: String,
    pub d: u32,
    pub art: Option<String>,
    pub mode: String,
    /// Shown in the UI so the user can tell two same-named files apart.
    pub path: String,
}

fn id_for(path: &Path) -> String {
    format!("{:x}", md5::compute(path.to_string_lossy().as_bytes()))
}

/// Finds `needle` in `hay` ASCII case-insensitively and returns the byte range
/// in `hay`.
///
/// `to_lowercase()` is not length-preserving — `İ` (U+0130) folds to `i` plus a
/// combining dot — so an offset taken from a folded copy points somewhere else
/// in the original, whether it is counted in bytes or in chars. Only ASCII is
/// folded here, which is all the tags being stripped need, and an ASCII byte
/// never occurs inside a multi-byte character, so a byte match always lands on
/// a character boundary.
fn find_ci(hay: &str, needle: &str) -> Option<std::ops::Range<usize>> {
    let n = needle.as_bytes();
    if n.is_empty() || !needle.is_ascii() || n.len() > hay.len() {
        return None;
    }
    let h = hay.as_bytes();
    (0..=h.len() - n.len()).find_map(|start| {
        h[start..start + n.len()]
            .iter()
            .zip(n)
            .all(|(a, b)| a.eq_ignore_ascii_case(b))
            .then_some(start..start + n.len())
    })
}

pub fn path_of(id: &str) -> Option<PathBuf> {
    FILES.lock().ok()?.as_ref()?.get(id).cloned()
}

fn remember(id: String, path: PathBuf) {
    if let Ok(mut g) = FILES.lock() {
        g.get_or_insert_with(HashMap::new).insert(id, path);
    }
}

/// "01 - Artist - Title.mp3" / "Artist - Title.flac" / "Title.wav"
fn parse_name(stem: &str) -> (String, String) {
    let cleaned = stem.trim();
    // Drop a leading track number: "07 ", "07. ", "07 - "
    let no_num = {
        let bytes = cleaned.as_bytes();
        let digits = bytes.iter().take_while(|b| b.is_ascii_digit()).count();
        if digits > 0 && digits <= 3 && cleaned.len() > digits {
            cleaned[digits..]
                .trim_start_matches([' ', '.', '-', '_'])
                .trim()
        } else {
            cleaned
        }
    };
    // Downloaded files routinely use underscores where the original had
    // spaces ("artist__feat._Sqwore__320kbps"), which produced titles that
    // looked like corrupted text. Collapse them first, and strip the quality
    // and source tags that add nothing to a track name.
    let spaced = no_num.replace('_', " ");
    let mut s = spaced.as_str().trim().to_string();
    for tag in [
        "320kbps",
        "256kbps",
        "192kbps",
        "128kbps",
        "320 kbps",
        "(Official Video)",
        "(Official Audio)",
        "[Official Video]",
        "(Lyrics)",
        "(Audio)",
        "(HD)",
        "[HD]",
        "(HQ)",
        "[HQ]",
    ] {
        // Case-insensitive removal without pulling in a regex dependency.
        //
        // Three bugs lived here. First, the byte offset came from
        // `to_lowercase()` and was then applied to the original string: for any
        // name containing non-ASCII characters whose lowercase form has a
        // different UTF-8 length that offset lands mid-character and
        // `replace_range` panics, taking the whole scan with it. Second, the
        // repair for that counted chars in the folded copy instead, which is
        // wrong for the same reason one level down — `İ` folds to two
        // characters, so every offset after it was one too high and the wrong
        // slice was removed ("İstanbul - (HD) Night" became "İstanbul -
        // (Night"). Third, bare "HD"/"HQ" matched inside ordinary words —
        // "Shdow", "HQuartet" — so those tags are only stripped when
        // bracketed.
        //
        // Every tag is ASCII, so the search folds ASCII only. That is exact,
        // length-preserving, and leaves no offset to map back.
        while let Some(hit) = find_ci(&s, tag) {
            s.replace_range(hit, "");
        }
    }
    // Tidy up what the removals left behind.
    let s = s
        .replace("()", "")
        .replace("[]", "")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    let s = s
        .trim()
        .trim_matches(['-', '–', ' ', '.'])
        .trim()
        .to_string();
    let cleaned = if s.is_empty() { no_num.to_string() } else { s };

    // " - " is the conventional separator, but a bare "-" is common too.
    let split = cleaned
        .split_once(" - ")
        .or_else(|| cleaned.split_once(" — "))
        .or_else(|| cleaned.split_once(" – "));
    match split {
        Some((a, t)) if !a.trim().is_empty() && !t.trim().is_empty() => {
            (a.trim().to_string(), t.trim().to_string())
        }
        _ => ("—".to_string(), cleaned),
    }
}

/// Test-only shim: parse_name is private, and the filename parser is the
/// only metadata source, so it needs direct coverage.
#[cfg(test)]
pub fn parse_name_pub(s: &str) -> (String, String) {
    parse_name(s)
}

fn is_audio(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|e| EXTENSIONS.contains(&e.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

fn track_from(path: &Path) -> Option<LocalTrack> {
    if !is_audio(path) || !path.is_file() {
        return None;
    }
    let stem = path.file_stem()?.to_string_lossy().to_string();
    let (a, t) = parse_name(&stem);
    let id = id_for(path);
    remember(id.clone(), path.to_path_buf());
    Some(LocalTrack {
        id,
        s: "local".into(),
        t,
        a,
        al: path
            .parent()
            .and_then(|p| p.file_name())
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_default(),
        // Duration needs a decoder; the <audio> element reports the real value
        // once it loads metadata, and the frontend writes it back over this 0.
        d: 0,
        art: None,
        mode: "local".into(),
        path: path.to_string_lossy().to_string(),
    })
}

/// Registers explicit files (from the picker) and returns them as tracks.
#[tauri::command]
pub fn local_add(paths: Vec<String>) -> Vec<LocalTrack> {
    paths
        .iter()
        .filter_map(|p| track_from(Path::new(p)))
        .collect()
}

/// Walks a folder (one level of recursion is plenty for album/artist layouts).
#[tauri::command]
pub fn local_scan(folder: String, depth: Option<u8>) -> Result<Vec<LocalTrack>, String> {
    let root = PathBuf::from(&folder);
    if !root.is_dir() {
        return Err("not a folder".into());
    }
    let mut out = Vec::new();
    walk(&root, depth.unwrap_or(3), &mut out);
    out.sort_by_key(|x| x.path.to_lowercase());
    Ok(out)
}

fn walk(dir: &Path, depth: u8, out: &mut Vec<LocalTrack>) {
    // A deep music folder can hold tens of thousands of files; stop early
    // rather than freeze the UI waiting for a full traversal.
    if out.len() >= 5000 {
        return;
    }
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            if depth > 0 {
                walk(&path, depth - 1, out);
            }
        } else if let Some(tr) = track_from(&path) {
            out.push(tr);
        }
    }
}

/// Re-registers paths saved by the frontend on a previous run, so
/// `/stream/local/<id>` keeps resolving after a restart.
#[tauri::command]
pub fn local_rehydrate(paths: Vec<String>) -> usize {
    let mut n = 0;
    for p in paths {
        let path = PathBuf::from(&p);
        if path.is_file() {
            remember(id_for(&path), path);
            n += 1;
        }
    }
    n
}

/// Registers finished downloads so `/stream/local/<id>` can serve them, and
/// returns the ones that still exist — the player streams the rest.
///
/// Async, unlike `local_add`: the whole list is checked at every start, and a
/// path on an unplugged drive or a sleeping network share can hold a single
/// `stat` for seconds. In a synchronous command that is seconds of a frozen
/// window; here it is a thread of the blocking pool.
#[tauri::command]
pub async fn local_offline(paths: Vec<String>) -> Vec<LocalTrack> {
    tokio::task::spawn_blocking(move || local_add(paths))
        .await
        .unwrap_or_default()
}

/// `local_scan` on the blocking pool, for looking through the download folder
/// (files saved before downloads were remembered) without stalling the window.
#[tauri::command]
pub async fn local_scan_bg(folder: String, depth: Option<u8>) -> Result<Vec<LocalTrack>, String> {
    tokio::task::spawn_blocking(move || local_scan(folder, depth))
        .await
        .map_err(|e| e.to_string())?
}

/// Content type from the extension — the proxy has to declare one and there's
/// no server to ask.
pub fn mime_of(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default()
        .as_str()
    {
        "mp3" => "audio/mpeg",
        "flac" => "audio/flac",
        "wav" => "audio/wav",
        "ogg" | "oga" | "opus" => "audio/ogg",
        "m4a" | "aac" => "audio/mp4",
        "webm" => "audio/webm",
        _ => "application/octet-stream",
    }
}

/// Rejects a download target that we should not be writing into.
///
/// `folder` arrives from the frontend. It is normally a directory the user
/// picked, but nothing in the IPC boundary guarantees that, so the checks are:
/// absolute, not a system location, and at most one new level deep. The last
/// rule is what stops `create_dir_all` from materialising a whole tree in an
/// arbitrary place while still allowing the "one subfolder per playlist" case,
/// where the parent is the directory the user just chose.
fn validate_dir(dir: &Path) -> Result<(), String> {
    if !dir.is_absolute() {
        return Err("the download folder must be an absolute path".into());
    }
    if dir.components().any(|c| c.as_os_str() == "..") {
        return Err("the download folder must not contain ..".into());
    }
    if dir.is_dir() {
        return protect_system_dir(dir);
    }
    let parent = dir.parent().ok_or("invalid download folder")?;
    if !parent.is_dir() {
        return Err(format!(
            "{} does not exist; pick the download folder again",
            parent.display()
        ));
    }
    protect_system_dir(dir)
}

/// Writing into the OS's own directories is never what the user meant.
fn protect_system_dir(dir: &Path) -> Result<(), String> {
    let lower = dir.to_string_lossy().to_lowercase().replace('/', "\\");
    const DENY: &[&str] = &[
        "c:\\windows",
        "c:\\program files",
        "c:\\program files (x86)",
        "c:\\programdata",
        "/etc",
        "/bin",
        "/sbin",
        "/usr",
        "/system",
        "/library",
    ];
    let unixy = dir.to_string_lossy().to_lowercase();
    for bad in DENY {
        let hit = if bad.starts_with('/') {
            unixy == *bad || unixy.starts_with(&format!("{bad}/"))
        } else {
            lower == *bad || lower.starts_with(&format!("{bad}\\"))
        };
        if hit {
            return Err("that folder belongs to the system".into());
        }
    }
    Ok(())
}

/// Android's document picker returns content URIs, not ordinary paths.
/// Keep offline files in the application's own files directory instead.
#[tauri::command]
pub fn private_download_dir() -> Result<String, String> {
    let dir = crate::paths::root()?.join("Downloads");
    std::fs::create_dir_all(&dir).map_err(|e| format!("cannot prepare download folder: {e}"))?;
    Ok(dir.to_string_lossy().into_owned())
}

/// Quality and the output encoding are independent. In particular, producing
/// FLAC bytes from an MP3 is not a lossless *source*.
#[derive(Clone, Copy, PartialEq, Eq)]
enum DownloadEncoding {
    Original,
    Mp3(u16),
    Flac,
}

fn download_options(service: &str, quality: u8, format: &str, bitrate: Option<u16>) -> Result<DownloadEncoding, String> {
    if !matches!(service, "ym" | "sc" | "ytm") {
        return Err("this source does not support downloads".into());
    }
    if quality > 2 || (quality == 2 && service != "ym") || (quality == 0 && service == "sc") {
        return Err("this source does not offer that quality".into());
    }
    match (format, bitrate) {
        ("original", None) => Ok(DownloadEncoding::Original),
        ("mp3", Some(k @ (128 | 192 | 256 | 320))) => Ok(DownloadEncoding::Mp3(k)),
        ("flac", None) if quality == 2 => Ok(DownloadEncoding::Flac),
        ("flac", _) => Err("FLAC export requires a verified lossless source".into()),
        _ => Err("unsupported export format or bitrate".into()),
    }
}

fn download_extension(ct: &str) -> Option<&'static str> {
    match ct.split(';').next()?.trim().to_ascii_lowercase().as_str() {
        "audio/webm" | "video/webm" => Some("webm"),
        "audio/mp4" | "video/mp4" | "audio/m4a" | "audio/x-m4a" => Some("m4a"),
        "audio/aac" | "audio/aacp" => Some("aac"),
        "audio/flac" | "audio/x-flac" => Some("flac"),
        "application/ogg" | "audio/ogg" => Some("ogg"),
        "audio/opus" => Some("opus"),
        "audio/wav" | "audio/x-wav" | "audio/vnd.wave" => Some("wav"),
        "audio/mpeg" | "audio/mp3" => Some("mp3"),
        _ => None,
    }
}

fn download_stem(input: &str) -> String {
    let stem: String = input.chars().map(|c| match c {
        '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '_',
        c if c.is_control() => '_',
        c => c,
    }).collect();
    stem.trim().trim_end_matches('.').chars().take(120).collect()
}

// Atomically claims a new pathname. Downloads and FFmpeg can run concurrently.
async fn reserve_download(dir: &Path, stem: &str, ext: &str) -> Result<(PathBuf, tokio::fs::File), String> {
    for n in 1..=999 {
        let suffix = if n == 1 { String::new() } else { format!(" ({n})") };
        let path = dir.join(format!("{stem}{suffix}.{ext}"));
        match tokio::fs::OpenOptions::new().write(true).create_new(true).open(&path).await {
            Ok(file) => return Ok((path, file)),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(format!("cannot write {}: {e}", path.display())),
        }
    }
    Err("too many files with that name".into())
}

struct DownloadSource<'a> {
    service: &'a str,
    id: &'a str,
    quality: u8,
    fmt: Option<String>,
}

async fn save_download(
    source: DownloadSource<'_>,
    name: &str,
    folder: Option<String>,
    output: DownloadEncoding,
    filters: &str,
) -> Result<String, String> {
    use tokio::io::AsyncWriteExt;
    let DownloadSource { service, id, quality, fmt } = source;
    let encode = !filters.is_empty() || output != DownloadEncoding::Original;
    let ff = if encode { Some(ffmpeg_bin_async().await.ok_or("ffmpeg-missing")?) } else { None };
    let dir = match folder {
        Some(f) if !f.trim().is_empty() => PathBuf::from(f),
        _ => {
            let home = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).ok_or("no home directory")?;
            PathBuf::from(home).join("Music").join("Meowave")
        }
    };
    validate_dir(&dir)?;
    let port = crate::stream_port_value().ok_or("the audio proxy is not running")?;
    let fmt = fmt.unwrap_or_else(|| "best".to_string());
    let url = format!("http://127.0.0.1:{port}/stream/{}/{}?k={}&hq={quality}&fmt={}&alt=0",
        urlencoding::encode(service), urlencoding::encode(id), crate::stream::token(), urlencoding::encode(&fmt));
    let mut resp = crate::api::media_client()?.get(&url).send().await.map_err(|_| "audio download failed".to_string())?;
    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        let reason: String = body.trim().chars().take(180).collect();
        return Err(format!("service returned {status}: {reason}"));
    }

    let ct = resp.headers().get("content-type").and_then(|v| v.to_str().ok()).unwrap_or("");
    let ext = download_extension(ct).ok_or("the service did not return a supported audio file")?;
    // A provider can fall back to MP3; reject it rather than mislabeling it.
    // In this release only native FLAC files are verifiable without decoding;
    // AAC and other MP4 variants are not considered lossless.
    // Capture the original body size before reading the prefix. A response
    // body can report its remaining length after a chunk is consumed.
    let expected = resp.content_length();
    let mut prefix = Vec::new();
    while prefix.len() < 4 {
        match resp.chunk().await.map_err(|_| "audio download failed".to_string())? {
            Some(part) => prefix.extend_from_slice(&part),
            None => break,
        }
    }
    if prefix.len() < 4 {
        return Err("service returned an empty or truncated audio stream".into());
    }
    if (quality == 2 || ext == "flac") && (ext != "flac" || !prefix.starts_with(b"fLaC")) {
        return Err("the track is not available as native lossless FLAC from this source".into());
    }
    let stem = download_stem(name);
    let stem = if stem.is_empty() { "track" } else { stem.as_str() };
    tokio::fs::create_dir_all(&dir).await.map_err(|e| format!("cannot create {}: {e}", dir.display()))?;
    // Capture the source once. Only a requested conversion invokes FFmpeg.
    let in_ext = if encode { "meowave-part" } else { ext };
    let (src, mut file) = reserve_download(&dir, stem, in_ext).await?;
    let write = async {
        let mut written = prefix.len() as u64;
        file.write_all(&prefix).await.map_err(|e| e.to_string())?;
        while let Some(chunk) = resp.chunk().await.map_err(|_| "audio download interrupted".to_string())? {
            file.write_all(&chunk).await.map_err(|e| e.to_string())?;
            written += chunk.len() as u64;
        }
        file.flush().await.map_err(|e| e.to_string())?;
        if expected.is_some_and(|len| len != written) {
            return Err("the audio download was incomplete".into());
        }
        Ok::<(), String>(())
    }.await;
    drop(file);
    if let Err(e) = write {
        let _ = tokio::fs::remove_file(&src).await;
        return Err(e);
    }
    let Some(ff) = ff else { return Ok(src.to_string_lossy().to_string()) };
    let (ext, codec, bitrate) = match output {
        DownloadEncoding::Mp3(k) => ("mp3", "libmp3lame", Some(format!("{k}k"))),
        DownloadEncoding::Flac => ("flac", "flac", None),
        DownloadEncoding::Original => {
            let _ = tokio::fs::remove_file(&src).await;
            return Err("effects require an explicit output encoder".into());
        }
    };
    let (dst, handle) = match reserve_download(&dir, stem, ext).await {
        Ok(v) => v,
        Err(e) => {
            let _ = tokio::fs::remove_file(&src).await;
            return Err(e);
        }
    };
    drop(handle);
    let filters = filters.to_string();
    let conversion = {
        let (src, dst) = (src.clone(), dst.clone());
        tokio::task::spawn_blocking(move || {
            let mut cmd = new_command(ff);
            cmd.args(["-nostdin", "-y", "-loglevel", "error", "-i"]).arg(&src)
                .args(["-map", "0:a:0", "-vn", "-c:a", codec]);
            if !filters.is_empty() { cmd.args(["-af", &filters]); }
            if let Some(bitrate) = bitrate { cmd.args(["-b:a", bitrate.as_str()]); }
            cmd.arg(&dst).status().is_ok_and(|s| s.success())
        }).await
    };
    let _ = tokio::fs::remove_file(&src).await;
    if !matches!(conversion, Ok(true)) || !tokio::fs::metadata(&dst).await.is_ok_and(|m| m.len() > 0) {
        let _ = tokio::fs::remove_file(&dst).await;
        return Err("FFmpeg could not create the requested audio format".into());
    }
    Ok(dst.to_string_lossy().to_string())
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn download_track(
    service: String, id: String, name: String, folder: Option<String>,
    quality: u8, fmt: Option<String>, output: String, bitrate: Option<u16>,
) -> Result<String, String> {
    let output = download_options(&service, quality, &output, bitrate)?;
    save_download(DownloadSource { service: &service, id: &id, quality, fmt }, &name, folder, output, "").await
}

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

fn new_command<S: AsRef<std::ffi::OsStr>>(program: S) -> std::process::Command {
    #[allow(unused_mut)]
    let mut cmd = std::process::Command::new(program);
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    cmd
}

/// Exports from the original input in one FFmpeg pass (EQ, rate, encoding).
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn download_processed(
    service: String, id: String, name: String, folder: Option<String>,
    quality: u8, gains: Vec<f32>, rate: f32, preserve_pitch: Option<bool>,
    suffix: Option<String>, fmt: Option<String>, output: String, bitrate: Option<u16>,
) -> Result<String, String> {
    let output = download_options(&service, quality, &output, bitrate)?;
    if output == DownloadEncoding::Original {
        return Err("effects require MP3 or FLAC output".into());
    }
    let tag = download_stem(suffix.as_deref().unwrap_or("processed"));
    // Trim only the track-name portion so the processed marker survives.
    let name = format!("{} ({})", download_stem(&name).chars().take(92).collect::<String>(),
        if tag.is_empty() { "processed".to_string() } else { tag.chars().take(23).collect() });
    let filters = build_filters(&gains, rate, preserve_pitch.unwrap_or(false));
    save_download(DownloadSource { service: &service, id: &id, quality, fmt }, &name, folder, output, &filters).await
}

/// Builds the ffmpeg filter chain for the equaliser and the rate.
///
/// Flat EQ at 1.0× produces an empty filter chain. An explicitly requested
/// encoding may still require a single FFmpeg pass.
fn build_filters(gains: &[f32], rate: f32, preserve_pitch: bool) -> String {
    // Same centre frequencies as the frontend's FREQ array. They have to match,
    // or the exported file will not sound like what was playing.
    const FREQ: [u32; 10] = [32, 60, 150, 400, 1000, 2400, 4000, 8000, 12000, 16000];
    let mut parts: Vec<String> = Vec::new();

    for (i, f) in FREQ.iter().enumerate() {
        let g = gains.get(i).copied().unwrap_or(0.0);
        // Below a tenth of a dB is inaudible and only costs a filter stage.
        if g.abs() < 0.1 {
            continue;
        }
        // width_type=q with q=1.05 mirrors the BiquadFilterNode settings used
        // for playback, so the exported curve matches the live one.
        parts.push(format!("equalizer=f={f}:width_type=q:w=1.05:g={g:.2}"));
    }

    let r = if rate.is_finite() { rate } else { 1.0 };
    if (r - 1.0).abs() > 0.005 {
        let r = r.clamp(0.25, 4.0);
        if preserve_pitch {
            // atempo is limited to 0.5..=2.0, so anything wider is split into
            // several stages whose product is the requested rate.
            let mut left = r;
            while left > 2.0 {
                parts.push("atempo=2.0".into());
                left /= 2.0;
            }
            while left < 0.5 {
                parts.push("atempo=0.5".into());
                left /= 0.5;
            }
            parts.push(format!("atempo={left:.4}"));
        } else {
            let base_sr: u32 = 44100;
            let target_sr = ((base_sr as f32) * r).round() as u32;
            parts.push(format!("aresample={base_sr},asetrate={target_sr},aresample={base_sr}"));
        }
    }

    parts.join(",")
}

/// Locates ffmpeg without requiring it to be installed system-wide.
///
/// Cache only confirmed, nonempty executables. A failed initial check must
/// not hide a later system installation or a sidecar staged after startup.
fn ffmpeg_bin() -> Option<std::path::PathBuf> {
    static FOUND: Mutex<Option<std::path::PathBuf>> = Mutex::new(None);
    if let Ok(guard) = FOUND.lock() {
        if let Some(path) = guard.as_ref().filter(|p| ffmpeg_executable(p)) {
            return Some(path.clone());
        }
    }
    let found = locate_ffmpeg();
    if let Ok(mut guard) = FOUND.lock() {
        *guard = found.clone();
    }
    found
}

fn ffmpeg_executable(path: &std::path::Path) -> bool {
    let Ok(meta) = path.metadata() else { return false };
    let available = meta.is_file() && meta.len() > 0;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        available && meta.permissions().mode() & 0o111 != 0
    }
    #[cfg(not(unix))]
    {
        available
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn ffmpeg_ready(path: &std::path::Path) -> bool {
    if !ffmpeg_executable(path) { return false; }
    let Ok(result) = new_command(path).args(["-hide_banner", "-encoders"]).output() else { return false };
    let list = String::from_utf8_lossy(&result.stdout);
    result.status.success() && list.contains("libmp3lame") && list.contains("flac")
}

fn locate_ffmpeg() -> Option<std::path::PathBuf> {
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        None
    }
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        // The bundled copy first. `externalBin` in tauri.conf.json installs it right
    // next to our own executable with the target-triple suffix stripped, so the
    // installed layout is meowave.exe + ffmpeg.exe in one directory.
    //
    // Preferred over PATH deliberately: a version we ship is a version we have
    // verified has libmp3lame, atempo and equalizer (see
    // scripts/fetch-ffmpeg.mjs). A system ffmpeg can be an ancient build, or a
    // shell shim, or something else entirely named ffmpeg.
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let local = dir.join(if cfg!(windows) { "ffmpeg.exe" } else { "ffmpeg" });
            if ffmpeg_ready(&local) {
                return Some(local);
            }
            // `cargo tauri dev` runs from target/debug, where the sidecar is not
            // copied; fall back to the checkout so processing works in dev too.
            #[cfg(debug_assertions)]
            for up in [2usize, 3] {
                let mut root = dir.to_path_buf();
                for _ in 0..up {
                    root = match root.parent() {
                        Some(p) => p.to_path_buf(),
                        None => break,
                    };
                }
                let candidate = root.join("ffmpeg").join(if cfg!(windows) {
                    "ffmpeg-x86_64-pc-windows-msvc.exe"
                } else if cfg!(target_arch = "x86_64") {
                    "ffmpeg-x86_64-unknown-linux-gnu"
                } else if cfg!(target_arch = "aarch64") {
                    "ffmpeg-aarch64-unknown-linux-gnu"
                } else {
                    "ffmpeg"
                });
                if ffmpeg_ready(&candidate) {
                    return Some(candidate);
                }
                let fallback = root.join("ffmpeg").join("ffmpeg");
                if ffmpeg_ready(&fallback) {
                    return Some(fallback);
                }
            }
        }
    }
    // Common fixed locations on Unix, probed before PATH: a GUI launch on
    // macOS does not inherit a shell profile, so Homebrew's prefix
    // (/opt/homebrew/bin) never reaches `which`. The same list covers the
    // usual Linux install roots.
    #[cfg(unix)]
    for p in [
        "/opt/homebrew/bin/ffmpeg",
        "/usr/local/bin/ffmpeg",
        "/usr/bin/ffmpeg",
        "/snap/bin/ffmpeg",
    ] {
        let candidate = std::path::PathBuf::from(p);
        if ffmpeg_ready(&candidate) {
            return Some(candidate);
        }
    }
    // Then PATH.
    let probe = new_command(if cfg!(windows) { "where" } else { "which" })
        .arg("ffmpeg")
        .output()
        .ok()?;
    if !probe.status.success() {
        return None;
    }
    String::from_utf8_lossy(&probe.stdout)
        .lines()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(std::path::PathBuf::from)
        .find(|path| ffmpeg_ready(path))
    }
}

/// `ffmpeg_bin` from async context: the first call spawns `where`/`which`.
async fn ffmpeg_bin_async() -> Option<std::path::PathBuf> {
    tokio::task::spawn_blocking(ffmpeg_bin).await.ok().flatten()
}

async fn has_ffmpeg_async() -> bool {
    ffmpeg_bin_async().await.is_some()
}

/// Whether mp3 conversion is possible on this machine, so the UI can say so
/// instead of silently producing .webm files.
#[tauri::command]
pub async fn has_ffmpeg() -> bool {
    has_ffmpeg_async().await
}

/// Opens a URL in the user's default browser.
///
/// A backup for the opener plugin: if its permission or registration is ever
/// missing, links must still open somewhere real instead of silently doing
/// nothing. Only http(s) is accepted — handing an arbitrary scheme to the
/// shell would let a crafted URL launch a local program.
#[tauri::command]
pub fn open_external(url: String) -> Result<(), String> {
    let u = url.trim();
    if !(u.starts_with("http://") || u.starts_with("https://")) {
        return Err("only http(s) links can be opened".into());
    }
    if u.contains('\n') || u.contains('\r') {
        return Err("invalid url".into());
    }
    #[cfg(target_os = "windows")]
    {
        // `cmd /c start` would need escaping of & and ^; ShellExecute via
        // rundll32 avoids the shell entirely.
        new_command("rundll32.exe")
            .args(["url.dll,FileProtocolHandler", u])
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "macos")]
    std::process::Command::new("open")
        .arg(u)
        .spawn()
        .map_err(|e| e.to_string())?;
    #[cfg(all(unix, not(target_os = "macos")))]
    std::process::Command::new("xdg-open")
        .arg(u)
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn download_quality_output_and_bitrate_are_separate() {
        assert!(download_options("ym", 2, "original", None).is_ok());
        assert!(download_options("ym", 2, "flac", None).is_ok());
        assert!(download_options("ym", 2, "mp3", Some(320)).is_ok());
        assert!(download_options("ym", 1, "flac", None).is_err());
        assert!(download_options("ytm", 2, "flac", None).is_err());
        assert!(download_options("sc", 0, "original", None).is_err());
        assert!(download_options("ym", 1, "mp3", Some(999)).is_err());
        assert!(download_options("ym", 1, "original", Some(192)).is_err());
    }
    #[test]
    fn download_extensions_are_honest() {
        assert_eq!(download_extension("audio/aac"), Some("aac"));
        assert_eq!(download_extension("audio/mp4; codecs=mp4a.40.2"), Some("m4a"));
        assert_eq!(download_extension("text/html"), None);
    }

    #[test]
    fn empty_ffmpeg_placeholder_is_not_an_encoder() {
        let path = std::env::temp_dir().join(format!(
            "meowave-empty-ffmpeg-{}-{}",
            std::process::id(), rand::random::<u64>()
        ));
        let placeholder = std::fs::File::create_new(&path).unwrap();
        drop(placeholder);
        assert!(!ffmpeg_executable(&path));
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn test_build_filters_eq_frequencies() {
        let gains = vec![3.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, -2.5];
        let f = build_filters(&gains, 1.0, false);
        assert!(f.contains("equalizer=f=32:width_type=q:w=1.05:g=3.00"));
        assert!(f.contains("equalizer=f=16000:width_type=q:w=1.05:g=-2.50"));
    }

    #[test]
    fn test_build_filters_pitch_altering() {
        let f = build_filters(&[], 1.25, false);
        assert!(f.contains("asetrate=55125"));
        assert!(f.contains("aresample=44100"));
        assert!(!f.contains("atempo"));
    }

    #[test]
    fn test_build_filters_pitch_preserving() {
        let f = build_filters(&[], 1.25, true);
        assert!(f.contains("atempo=1.25"));
        assert!(!f.contains("asetrate"));
    }
}

