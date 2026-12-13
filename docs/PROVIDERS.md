# Connecting music accounts / Подключение музыкальных аккаунтов

## Spotify (desktop)

1. Create **your own** application in the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) with Web API access. Follow its current account, development-mode and allowed-user requirements.
2. In your app settings register the redirect URI **http://127.0.0.1:8080/callback**. Use **127.0.0.1**, not **localhost**. Spotify's [loopback/PKCE rules](https://developer.spotify.com/documentation/web-api/concepts/redirect_uri) govern substitutions if port 8080 is in use.
3. In Meowave, open **Settings → Accounts → Spotify → Client ID** and enter the dashboard's **Client ID** (a public identifier, not the Client Secret). Select **Sign in**.
4. Sign in on Spotify's own page in the system browser and approve the requested library permissions. Choose/switch the account and browser profile using the browser's own controls. An existing browser session may be reused by Spotify; Meowave does not enumerate profiles, sign out of websites, or transfer cookies.
5. The local callback finishes the [Authorization Code with PKCE flow](https://developer.spotify.com/documentation/web-api/tutorials/code-pkce-flow). Meowave exchanges the code for officially issued tokens itself and stores them outside the repository. Disconnecting in Meowave deletes its local tokens, not the browser session. To remove the app's grant as well, use Spotify's account settings.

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

## Tokens and credentials

Use only tokens issued by a provider to your own registered app and explicitly intended for the operation. Do not copy website cookies, browser storage, another client's app credentials, or account passwords into Meowave. Do not put tokens or client secrets in Git, app configurations tracked by Git, screenshots, issue reports, or chat. There is intentionally no generic token-paste field: each integration must understand scopes, the token endpoint, refresh and revocation for its specific official API.
