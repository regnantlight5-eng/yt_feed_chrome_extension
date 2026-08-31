# YT Feed — Chrome Extension

Send the currently opened YouTube video to yourself on Telegram, through the
existing **YouTube Feed Bot** backend. The extension is a thin, untrusted
client: it never talks to Telegram or YouTube directly and contains no
secrets.

```
Chrome Extension ──Bearer <per-user token>──▶ Bot HTTP API (aiohttp)
                                                 │ token → verified Telegram user id
                                                 ▼
                    existing pipeline: planner → yt-dlp → ffmpeg → Telegram
                                                 ▼
                                   your Telegram chat (native video/audio)
```

## 1. Loading the extension in Chrome (development)

1. Open `chrome://extensions`.
2. Enable **Developer mode** (toggle in the top-right corner).
3. Click **Load unpacked** and select this folder (`yt_feed_chrome_extension`).
4. Pin the **YT Feed** icon to the toolbar.

That's it — there is no build step. The extension is plain ES modules.

## 2. How the extension communicates with the bot

The bot process serves a small HTTP API (same process as the Telegram bot,
aiohttp, default `http://127.0.0.1:8787`):

| Method | Path              | Auth   | Purpose                                              |
|--------|-------------------|--------|------------------------------------------------------|
| GET    | `/api/v1/health`  | public | Liveness + the bot's `t.me` username                 |
| GET    | `/api/v1/me`      | token  | The Telegram identity bound to the token             |
| POST   | `/api/v1/send`    | token  | Queue a one-shot "send me this video" job → `202 {job_id}` |
| GET    | `/api/v1/jobs/{id}` | token | Poll job status (`queued`/`processing`/`delivered`/`failed`) |

`POST /api/v1/send` body:

```json
{
  "url": "https://www.youtube.com/watch?v=VIDEO_ID",
  "media_type": "video",            // or "audio"
  "video_quality": "720p",          // best | 1080p | 720p | 480p | 360p | 240p
  "audio_bitrate_kbps": 320         // 320 | 192 | 128 (audio only)
}
```

The backend validates the URL (must be a YouTube *video*), reuses the bot's
existing quality planning / yt-dlp / ffmpeg pipeline, and delivers the result
with `sendVideo` / `sendAudio` (native Telegram players, not documents).
Job failures carry stable machine-readable `error_code`s
(`too_large`, `blocked`, `not_started`, `video_unavailable`, `download_failed`,
`transient`, …) which the extension maps to localized messages.

## 3. Required backend configuration

The API is enabled by default. Optional overrides in the bot's `.env`:

```ini
API_ENABLED=1            # 0 disables the HTTP server entirely
API_HOST=127.0.0.1       # keep localhost unless you add a TLS reverse proxy
API_PORT=8787
API_MAX_CONCURRENT_ONESHOTS=3   # in-flight jobs per user
API_RATE_LIMIT_REQUESTS=20      # requests per window per token
API_RATE_LIMIT_WINDOW=600       # window in seconds
```

**Remote use:** by default the API binds to `127.0.0.1`. To use the extension
from another machine, put a reverse proxy with TLS in front of the bot and
point the extension's *Backend URL* at it (e.g. `https://feed.example.com`).
Never expose the port to the internet without TLS — the token is a credential.

## 4. How Telegram account linking works

The extension authenticates with a **per-user API token** issued by the bot
itself (standard personal-access-token pattern — the same shape as GitHub PATs):

1. Open the existing bot in Telegram and send **`/link`**.
2. The bot replies with a token like `ytfeed_…`. The token is bound to the
   sender's **verified** Telegram user id (known to Telegram itself) and is
   shown exactly once; only its SHA-256 hash is stored server-side.
3. Paste the token into the extension (popup on first run, or the options
   page) and press **Connect**. The extension verifies it via
   `GET /api/v1/me` and remembers the linked identity locally.

Security properties:

- The **Telegram bot token never leaves the server** — it is not in the
  extension, not in any bundled file, and never sent to the client.
- The client can **never choose the recipient**: the backend derives the
  Telegram user id from the presented token, so a stolen/edited request can
  only ever send media to its owner.
- `/link` again regenerates the token (revoking the old one); **`/unlink`**
  revokes it and cancels in-flight requests.
- Abuse protection: per-token sliding-window rate limit + per-user cap on
  in-flight jobs (see §3).

## 5. Adding translations

The extension uses Chrome's standard i18n system:

- `_locales/en/messages.json` — English (the fallback; `default_locale`).
- `_locales/ru/messages.json` — Russian.

To add a language (e.g. German):

1. Copy `_locales/en/messages.json` to `_locales/de/messages.json`.
2. Translate every `"message"` value (keep `$1`-style placeholders and the
   same keys).
3. Chrome picks the language automatically from the browser's language list;
   anything unsupported falls back to English.

All user-facing strings (setup, settings, buttons, errors, notifications,
status messages) must go through `chrome.i18n.getMessage` via `lib/i18n.js`
— do not hardcode strings in JS/HTML.

## 6. Changing media quality options

The quality choices must stay compatible with the bot's planner:

- **Video quality** values are the bot's `QUALITY_OPTIONS`
  (`app/bot/keyboards.py`): `best`, `1080p`, `720p`, `480p`, `360p`, `240p`.
- **Audio quality** values are MP3 bitrates from the bot's `AUDIO_OPTIONS`:
  `320`, `256`, `192`, `160`, `128`, `96`, `64` kbps. The options page offers
  320/192/128 (High/Medium/Low).

To change the extension's choices, edit the `<select>` options in
`options/options.html` (values must match the bot's lists) and add matching
labels in both locale files. The backend rejects unknown values with `400`.

## 7. Building / packaging for release

There is no build step. To package:

1. Zip the folder contents (manifest.json at the zip root):

   ```powershell
   Compress-Archive -Path manifest.json,_locales,icons,lib,popup,options,background.js -DestinationPath yt-feed-extension.zip
   ```

2. For the Chrome Web Store, upload the zip in your developer dashboard.
   The store requires the `host_permissions` justification: the extension
   talks to a user-configurable backend URL, which cannot be known at install
   time.

## Project structure

```
yt_feed_chrome_extension/
├── manifest.json          # MV3 manifest (minimal permissions)
├── background.js          # service worker: send orchestration, notifications,
│                          #   context menu, job polling
├── lib/
│   ├── i18n.js            # chrome.i18n wrapper
│   ├── storage.js         # settings (chrome.storage.local)
│   ├── youtube.js         # YouTube video-URL detection
│   ├── api.js             # backend HTTP client
│   └── errors.js          # error code → localized message mapping
├── popup/                 # short UI: first-run setup or one-click send
├── options/               # full settings: backend, token, media type/quality
├── _locales/              # en (fallback) + ru
└── icons/                 # 16/32/48/128
```

**Permissions** (all required, none extra):

- `storage` — persist settings/token.
- `contextMenus` — right-click on the toolbar icon → settings.
- `notifications` — progress/result feedback for the long-running send.
- `host_permissions: http(s)://*/*` — the backend URL is user-configurable
  and unknown at install time; MV3 requires host permissions for
  cross-origin fetches from the service worker.