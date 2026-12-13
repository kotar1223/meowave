//! Yandex Music library adapter for pre-existing credentials.

use serde::Serialize;

#[tauri::command]
pub fn ym_available() -> bool {
    true
}

#[derive(Serialize)]
pub struct YmPlaylist {
    pub id: String,
    pub name: String,
    pub total: u32,
}

/// Raw track rows shaped like the Spotify importer's: {t,a,al,d} plus the
/// native id (`i`), so frontend matching can prefer the real, playable
/// Yandex source over a name-match elsewhere.
fn ym_row(v: &serde_json::Value) -> Option<serde_json::Value> {
    let id = v.get("id").map(|i| match i {
        serde_json::Value::String(s) => s.clone(),
        other => other.to_string(),
    })?;
    let t = v.get("title").and_then(|x| x.as_str())?;
    if t.is_empty() {
        return None;
    }
    let a = v
        .get("artists")
        .and_then(|x| x.as_array())
        .map(|xs| {
            xs.iter()
                .filter_map(|x| x.get("name").and_then(|n| n.as_str()))
                .collect::<Vec<_>>()
                .join(", ")
        })
        .unwrap_or_default();
    let al = v
        .get("albums")
        .and_then(|x| x.as_array())
        .and_then(|xs| xs.first())
        .and_then(|x| x.get("title"))
        .and_then(|x| x.as_str())
        .unwrap_or("")
        .to_string();
    let d = v.get("durationMs").and_then(|x| x.as_u64()).unwrap_or(0) as f64 / 1000.0;
    let exp = v
        .get("contentWarning")
        .and_then(|x| x.as_str())
        .map(|s| s == "explicit")
        .unwrap_or(false)
        || v.get("explicit").and_then(|x| x.as_bool()).unwrap_or(false);
    // The cover travels with the row: without it every imported track sat in
    // the library as a grey note.
    let art = crate::api::ym_cover(v, "400x400");
    Some(serde_json::json!({ "i": id, "t": t, "a": a, "al": al, "d": d, "exp": exp, "art": art }))
}

fn ym_api(path: &str, token: &str) -> Result<reqwest::RequestBuilder, String> {
    let clean_token = token.trim().strip_prefix("OAuth ").unwrap_or(token.trim());
    Ok(crate::api::client()?
        .get(format!("{}{}", crate::api::YM_API, path))
        .header("Authorization", format!("OAuth {clean_token}"))
        .header("X-Yandex-Music-Client", "YandexMusicAndroid/24023621"))
}

async fn ym_token() -> Result<String, String> {
    crate::tokens::read_token("ym")?
        .ok_or_else(|| "нет токена Яндекс Музыки — войдите в аккаунт".to_string())
}

async fn ym_uid(token: &str) -> Result<String, String> {
    let v: serde_json::Value = ym_api("/account/status", token)?
        .send()
        .await
        .map_err(|e| format!("network: {e}"))?
        .error_for_status()
        .map_err(|e| format!("Yandex: {e}"))?
        .json()
        .await
        .map_err(|e| format!("bad response: {e}"))?;
    Ok(extract_uid(&v).unwrap_or_else(|| "me".to_string()))
}

pub(crate) fn extract_uid(v: &serde_json::Value) -> Option<String> {
    v.pointer("/result/account/uid")
        .or_else(|| v.pointer("/result/account/id"))
        .or_else(|| v.pointer("/result/user/uid"))
        .or_else(|| v.pointer("/result/subAccount/uid"))
        .or_else(|| v.pointer("/result/default_email"))
        .and_then(|u| match u {
            serde_json::Value::Number(n) => Some(n.to_string()),
            serde_json::Value::String(s) if !s.trim().is_empty() => Some(s.trim().to_string()),
            _ => None,
        })
}

/// Liked tracks: /tracks are returned as {id, albumId} pairs plus a `tracks`
/// array of full objects; page through the library (50 likes per call).
#[tauri::command]
pub async fn ym_liked_tracks() -> Result<Vec<serde_json::Value>, String> {
    let token = ym_token().await?;
    let uid = ym_uid(&token).await?;
    let mut full: Vec<serde_json::Value> = Vec::new();
    let mut seen = std::collections::HashSet::new();
    // The likes endpoint has no cursor; it returns the whole library. Bound it
    // defensively all the same: 60 pages × 50 = far past any honest library.
    for page in 0..60u32 {
        let before_len = full.len();
        let v: serde_json::Value = ym_api(&format!("/users/{uid}/likes/tracks?page={page}&per-page=50"), &token)?
            .send()
            .await
            .map_err(|e| format!("network: {e}"))?
            .error_for_status()
            .map_err(|e| format!("Yandex: {e}"))?
            .json()
            .await
            .map_err(|e| format!("bad response: {e}"))?;
        let library_ids = v
            .pointer("/result/library/tracks")
            .and_then(|x| x.as_array())
            .cloned()
            .unwrap_or_default();
        if library_ids.is_empty() {
            break;
        }
        // Full track objects ride along in result.tracks for this page.
        if let Some(rows) = v.pointer("/result/tracks").and_then(|x| x.as_array()) {
            for tr in rows {
                if let Some(row) = ym_row(tr) {
                    let key = row["i"].as_str().unwrap_or("").to_string();
                    if seen.insert(key) {
                        full.push(row);
                    }
                }
            }
        }
        // Older responses put the ids only in library.tracks; resolve them in batches of 50.
        /* Resolve the bare ids when *this page* carried no full objects. The
           test used to be `full.is_empty()`, which asks about the whole
           accumulator rather than this page: once any page had resolved
           something, every later page that returned ids only was skipped, so
           everything past the first page was silently lost. */
        if full.len() == before_len {
            let ids: Vec<String> = library_ids
                .iter()
                .filter_map(|x| {
                    x.get("id").map(|i| match i {
                        serde_json::Value::String(s) => s.clone(),
                        other => other.to_string(),
                    })
                })
                .collect();
            if ids.is_empty() {
                break;
            }
            for chunk in ids.chunks(50) {
                let batch = chunk.join(",");
                let clean_token = token.trim().strip_prefix("OAuth ").unwrap_or(token.trim());
                let v2: serde_json::Value = match crate::api::client() {
                    Ok(c) => c.post(format!("{}/tracks", crate::api::YM_API))
                        .header("Authorization", format!("OAuth {clean_token}"))
                        .header("X-Yandex-Music-Client", "YandexMusicAndroid/24023621")
                        .form(&[("track-ids", &batch)])
                        .send()
                        .await
                        .map_err(|e| format!("network: {e}"))?
                        .error_for_status()
                        .map_err(|e| format!("Yandex: {e}"))?
                        .json()
                        .await
                        .map_err(|e| format!("bad response: {e}"))?,
                    Err(_) => continue,
                };
                if let Some(rows) = v2.pointer("/result").and_then(|x| x.as_array()) {
                    for tr in rows {
                        if let Some(row) = ym_row(tr) {
                            let key = row["i"].as_str().unwrap_or("").to_string();
                            if seen.insert(key) {
                                full.push(row);
                            }
                        }
                    }
                }
            }
        }
        if full.len() == before_len {
            break;
        }
    }
    Ok(full)
}

/// The user's playlists (own first, then liked ones), enough to import from.
#[tauri::command]
pub async fn ym_playlists() -> Result<Vec<YmPlaylist>, String> {
    let token = ym_token().await?;
    let uid = ym_uid(&token).await?;
    let v: serde_json::Value = ym_api(&format!("/users/{uid}/playlists/list"), &token)?
        .send()
        .await
        .map_err(|e| format!("network: {e}"))?
        .error_for_status()
        .map_err(|e| format!("Yandex: {e}"))?
        .json()
        .await
        .map_err(|e| format!("bad response: {e}"))?;
    Ok(v.pointer("/result")
        .and_then(|x| x.as_array())
        .map(|rows| {
            rows.iter()
                .filter_map(|p| {
                    let kind = p.get("kind").map(|k| match k {
                        serde_json::Value::String(s) => s.clone(),
                        other => other.to_string(),
                    })?;
                    Some(YmPlaylist {
                        id: kind,
                        name: p
                            .get("title")
                            .and_then(|x| x.as_str())
                            .unwrap_or("—")
                            .to_string(),
                        total: p
                            .get("trackCount")
                            .and_then(|x| x.as_u64())
                            .unwrap_or(0) as u32,
                    })
                })
                .collect()
        })
        .unwrap_or_default())
}

/// Tracks of one playlist, paginated (Yandex returns ~150 byte rows of
/// {id,albumId} and a parallel `tracks` array; both are read).
#[tauri::command]
pub async fn ym_playlist_tracks(kind: String) -> Result<Vec<serde_json::Value>, String> {
    let token = ym_token().await?;
    let uid = ym_uid(&token).await?;
    let mut out: Vec<serde_json::Value> = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for page in 0..40u32 {
        let v: serde_json::Value = ym_api(
            &format!("/users/{uid}/playlists/{kind}?page={page}&per-page=100&mix=extra"),
            &token,
        )?
        .send()
        .await
        .map_err(|e| format!("network: {e}"))?
        .error_for_status()
        .map_err(|e| format!("Yandex: {e}"))?
        .json()
        .await
        .map_err(|e| format!("bad response: {e}"))?;
        let rows = v
            .pointer("/result/tracks")
            .and_then(|x| x.as_array())
            .cloned()
            .unwrap_or_default();
        if rows.is_empty() {
            break;
        }
        let before = out.len();
        for tr in rows.iter().filter(|t| t.get("title").is_some()) {
            if let Some(row) = ym_row(tr) {
                let key = row["i"].as_str().unwrap_or("").to_string();
                if seen.insert(key) {
                    out.push(row);
                }
            }
        }
        // Track ids with no inline object: resolve in one batch.
        let ids: Vec<String> = rows
            .iter()
            .filter(|t| t.get("title").is_none())
            .filter_map(|t| {
                t.get("id").map(|i| match i {
                    serde_json::Value::String(s) => s.clone(),
                    other => other.to_string(),
                })
            })
            .collect();
        if !ids.is_empty() {
            let batch = ids.join(",");
            let v2: serde_json::Value = ym_api(&format!("/tracks/{batch}"), &token)?
                .send()
                .await
                .map_err(|e| format!("network: {e}"))?
                .error_for_status()
                .map_err(|e| format!("Yandex: {e}"))?
                .json()
                .await
                .map_err(|e| format!("bad response: {e}"))?;
            if let Some(rows2) = v2.pointer("/result").and_then(|x| x.as_array()) {
                for tr in rows2 {
                    if let Some(row) = ym_row(tr) {
                        let key = row["i"].as_str().unwrap_or("").to_string();
                        if seen.insert(key) {
                            out.push(row);
                        }
                    }
                }
            }
        }
        if out.len() == before {
            break;
        }
        if out.len() >= 1000 {
            break;
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_extract_uid_number() {
        let v = serde_json::json!({
            "result": {
                "account": {
                    "uid": 123456789
                }
            }
        });
        assert_eq!(extract_uid(&v), Some("123456789".to_string()));
    }

    #[test]
    fn test_extract_uid_string() {
        let v = serde_json::json!({
            "result": {
                "account": {
                    "uid": "987654321"
                }
            }
        });
        assert_eq!(extract_uid(&v), Some("987654321".to_string()));
    }

    #[test]
    fn test_extract_uid_fallback_id() {
        let v = serde_json::json!({
            "result": {
                "account": {
                    "id": 55555
                }
            }
        });
        assert_eq!(extract_uid(&v), Some("55555".to_string()));
    }

    #[test]
    fn test_ym_row_parsing() {
        let tr = serde_json::json!({
            "id": 4242,
            "title": "Space Song",
            "artists": [
                { "name": "Beach House" }
            ],
            "albums": [
                {
                    "title": "Depression Cherry",
                    "coverUri": "avatars.yandex.net/get-music-content/123/%%"
                }
            ],
            "durationMs": 320000
        });
        let row = ym_row(&tr).expect("parsed row");
        assert_eq!(row["i"], "4242");
        assert_eq!(row["t"], "Space Song");
        assert_eq!(row["a"], "Beach House");
        assert_eq!(row["al"], "Depression Cherry");
        assert_eq!(row["d"].as_f64().unwrap(), 320.0);
        // No coverUri of its own: the album's cover, with scheme and size.
        assert_eq!(row["art"], "https://avatars.yandex.net/get-music-content/123/400x400");
        let own = serde_json::json!({"id": 1, "title": "x", "coverUri": "avatars.yandex.net/get-music-content/9/%%"});
        assert_eq!(ym_row(&own).unwrap()["art"], "https://avatars.yandex.net/get-music-content/9/400x400");
        let og = serde_json::json!({"id": 2, "title": "y", "ogImage": "https://avatars.yandex.net/get-music-content/7/%%"});
        assert_eq!(ym_row(&og).unwrap()["art"], "https://avatars.yandex.net/get-music-content/7/400x400");
        let none = serde_json::json!({"id": 3, "title": "z", "coverUri": ""});
        assert!(ym_row(&none).unwrap()["art"].is_null());
    }

    #[test]
    fn unavailable_library_entries_are_not_imported_as_tracks() {
        for entry in [
            serde_json::json!({"id": 42, "title": ""}),
            serde_json::json!({"id": 42, "title": null}),
            serde_json::json!({"title": "Missing identifier"}),
        ] {
            assert!(ym_row(&entry).is_none());
        }
    }
}

