# Connecting music accounts / Подключение музыкальных аккаунтов

## Spotify (desktop and Android)

1. Create **your own** application in the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) with Web API access. Follow its current account, development-mode and allowed-user requirements.
2. In your app settings register the redirect URI **http://127.0.0.1:8080/callback**. Use **127.0.0.1**, not **localhost**. Spotify's [loopback/PKCE rules](https://developer.spotify.com/documentation/web-api/concepts/redirect_uri) govern substitutions if port 8080 is in use.
3. In Meowave, open **Settings → Accounts → Spotify → Client ID** and enter the dashboard's **Client ID** (a public identifier, not the Client Secret). Select **Sign in**.
4. Sign in on Spotify's own page in the system browser and approve the requested library permissions. Choose/switch the account and browser profile using the browser's own controls. An existing browser session may be reused by Spotify; Meowave does not enumerate profiles, sign out of websites, or transfer cookies.
5. The local callback finishes the [Authorization Code with PKCE flow](https://developer.spotify.com/documentation/web-api/tutorials/code-pkce-flow). Meowave exchanges the code for officially issued tokens itself and stores them outside the repository. Disconnecting in Meowave deletes its local tokens, not the browser session. To remove the app's grant as well, use Spotify's account settings.

### On a phone

- In the Android app, enter the same registered Client ID under **Settings → Accounts**. Open the authorization page in the phone's system browser. The callback address points to **this device**; do not copy it to a computer or another phone.
- After Spotify returns to the Meowave confirmation page in the browser, switch back to the app (Android Back or the recent-apps switcher). The browser only confirms permission, not that the app finished connecting. Meowave displays the final result and can resume checking after the app is backgrounded.
- Keep Meowave open in the recent-apps list until the sign-in completes. If Android kills or force-stops the app during the flow, or five minutes pass without a callback, start sign-in again from the app. No browser profile or web session is copied.
- On a Spotify error page, check the selected account is allowed by your developer app and verify the registered loopback URI. If the browser says it cannot reach localhost, reopen Meowave and start a fresh attempt. Private account import is separate from the public Spotify catalog switch.

Spotify account access in Meowave is for library metadata, not DRM playback or download.

## Other providers

| Service | Support for a new connection |
| --- | --- |
| YouTube Music | The website can open in the system browser. [YouTube Data API](https://developers.google.com/youtube/v3/docs/playlists/list) has its own authorized playlist features; it does not confer access to a YouTube Music private client session. |
| SoundCloud | The website can open in the system browser. A new approved OAuth integration is not configured in Meowave. |
| Deezer | The website can open in the system browser. A new approved OAuth integration is not configured in Meowave. |
| Yandex Music | The website can open in the system browser. No new supported music-account flow is configured in Meowave. |
| VK Music | Unavailable. Access to an identity does not authorize access to the music catalog. The [official VK ID Web SDK](https://github.com/VKCOM/vkid-web-sdk) supports identity login for an app registered with your own APP_ID and HTTPS redirect; it is not a VK Music API. Meowave does not ship a configured VK ID app or request audio access. |

Public sources are separate from sign-in. Existing installations may show library connections made by an earlier release; they can be disconnected without removing files on disk or logging you out of the system browser. Reconnecting these legacy sessions is not supported.

## Google / YouTube playlist import (not configured)

This branch does **not** implement a new Google account connection. The
existing **Open website** action is not a login to Meowave. The account screen
shows what is actually supported, not a simulated authorization result.

A future read-only importer requires all of the following:

- A maintainer-controlled Google Cloud project, YouTube Data API v3 enabled,
  its own OAuth consent screen/clients, approved accounts, and any required
  Google verification. See [YouTube API authorization](https://developers.google.com/youtube/data/guides/authentication).
- For Linux, Windows and macOS: a registered Desktop app OAuth client and the
  [documented system-browser authorization flow](https://developers.google.com/identity/protocols/oauth2/native-app)
  with PKCE and validated loopback callback. No manual token copy.
- For Android: a **separate** OAuth client registered to the real APK package
  and signing certificate fingerprint, with [Google Identity Services authorization](https://developer.android.com/identity/authorization).
  Google's [loopback migration guide](https://developers.google.com/identity/protocols/oauth2/resources/loopback-migration)
  explains why the desktop callback cannot be reused. A production build
  needs a stable signing identity and any required app verification.
- User consent for minimum read-only playlist access, private authorized
  metadata kept scoped to its owner, secure per-platform credential storage,
  disconnect/revocation, and failure handling when consent is cancelled or
  unavailable. [Playlists](https://developers.google.com/youtube/data/reference/rest/v3/playlists/list)
  and [playlist items](https://developers.google.com/youtube/data/reference/rest/v3/playlistItems/list)
  are metadata resources: they do not supply standalone audio streams.
  [YouTube developer policies](https://developers.google.com/youtube/terms/developer-policies)
  and branding/data-use requirements apply.

No Google project, matching app registration or real consent grant has been
verified for this build. No credentials should be sent in chat or committed to
version control. This capability guide is informational, not working OAuth;
the existing Spotify OAuth account flow remains unchanged.

## Tokens and credentials

Use only tokens issued by a provider to your own registered app and explicitly intended for the operation. Do not copy website cookies, browser storage, another client's app credentials, or account passwords into Meowave. Do not put tokens or client secrets in Git, app configurations tracked by Git, screenshots, issue reports, or chat. There is intentionally no generic token-paste field: each integration must understand scopes, the token endpoint, refresh and revocation for its specific official API.

## If a local file will not play

On Android, **My Files → Add files** uses the system picker. A file chosen this
way belongs to the current WebView session: pause, seek and resume work without
reselecting it, but after a full app restart you may have to pick it again.
If the file is missing, damaged, or cannot be decoded, the player stops and
asks you to select it again or try a different format. Automatic error
recovery does not search online services for a replacement for a local file.

Picking a local audio file does not require connecting any music account.
Signing in to a provider does not turn library metadata into playback rights.
