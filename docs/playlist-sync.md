# Playlist sync

Apple Music is the source of truth. The site copies playlists to private Spotify and YouTube Music playlists. It adds and removes tracks inside a mirror so the copy matches Apple. It never deletes the Spotify or YouTube playlist itself.

## Architecture

Each run reads playlists from Apple Music and writes the matched tracks to Spotify and YouTube Music.

- **Source.** In `all-library` mode (the default) the run lists every playlist in the Apple Music library, including editorial playlists saved to the library. Hand-listed rows in `playlistSyncSources` still apply and win when the Apple id is the same.
- **Targets.** Spotify and YouTube Music. A missing target is created as a private playlist on the first sync that has a matched track. The new id is stored in KV and reused.
- **Mirror titles.** A discovered playlist keeps its Apple Music name. Apple's Favourite Songs library playlist is the exception: Spotify and YouTube Music both use the title `Apple Music Favourites`, so the copy does not clash with a playlist that already has the Apple name. The sync recognises that playlist by a Favourite Songs kind or id when Apple sends one, and otherwise by the name Favourite Songs or Favorite Songs. A per-account `p.…` id is not enough on its own. A hand-listed source with the same Apple id keeps the name from `playlistSyncSources`. If `playlist-sync:targets` already has a mirror for that playlist under another title, the sync renames that playlist and does not create a second one. Other mirrors are left with the title they were created with.
- **Cron.** `0 */6 * * *`, every six hours, on production only. Preview deployments do not run it. This scheduled handler does all of the syncing.
- **Manual run.** `POST /api/playlist-sync/run` does not sync in the request. It stores `playlist-sync:run-requested` and returns `202` with `{ "queued": true, "nextScheduledRun" }`. It does not take the lock. The next cron performs the sync and clears the flag. `409` means a sync is already running.
- **Batch.** `all-library` aims for about five playlists per run. A large playlist can take the whole run. The rest wait. One playlist can be queued with `sourceId`. That cron syncs only that playlist and does not move the cursor. If it is still unfinished, the flag stays so the following cron continues it.
- **Cursor.** KV key `playlist-sync:cursor` stores the source id the next full run starts at. It moves forward after each playlist that finished, not only at the end. The last batch in a cycle can be shorter than five. The cursor then returns to the first playlist. If a playlist is only partly mirrored, the cursor stays on it. A playlist that has left Apple Music is skipped. Its mirror and its KV target are left in place.
- **Lock.** `playlist-sync:lock` lasts 15 minutes and is taken only by the cron. The run renews it while a large playlist is in progress, so a second run cannot start after 15 minutes and overlap it. Every write sets that same lifetime as a KV expiration. The lock is deleted when the run finishes. Workers KV allows about one write per second to a key, so the delete waits out that gap and retries a `429` or `5xx`. `Retry-After` is honoured, and the wait is at least one second. If the delete still fails, the run logs a warning and continues. The key then expires on its own, and the sync result is unchanged. `POST /run` never leaves a lock behind.
- **Large playlists.** Apple track reads continue past 2,000 tracks, up to 25,000 (250 pages of 100). A library playlist such as Favourite Songs is read in full. The run stops about 12 minutes in, before the scheduled handler is cancelled, and leaves the cursor on that playlist. Spotify writes are chunks of at most 100 tracks. A `429` or `5xx` on a Spotify read or write is tried a few times. `Retry-After` is honoured; otherwise the wait doubles, up to 8 seconds. Progress is saved after each chunk. The next run appends the remaining tracks instead of replacing the playlist from the start. A Spotify failure does not skip the YouTube write for that playlist.
- **Progress.** KV key `playlist-sync:work:<source id>` holds the in-progress playlist: Apple tracks read so far, the next Apple page, matched ids, and how many Spotify ids are already written. After each finished playlist the run writes `playlist-sync:last-result` and, for a full run, the cursor. A playlist that will continue has `deferred: true` on that report. The work record is removed when the mirror finishes.
- **Slug.** A discovered playlist gets a stable lowercase id: the first 32 hex characters of the SHA-256 of its Apple id. Renaming the playlist in Apple Music does not change the id. A hand-listed source keeps its own id.

Other KV keys in `LOCATION_KV`:

| Key                                   | What it holds                                                               |
| ------------------------------------- | --------------------------------------------------------------------------- |
| `playlist-sync:spotify:refresh-token` | Spotify refresh token                                                       |
| `playlist-sync:youtube:refresh-token` | Google refresh token                                                        |
| `playlist-sync:targets`               | Created Spotify and YouTube playlist ids, keyed by source id. Never pruned. |
| `playlist-sync:library`               | Last library list (id, name, Apple id) for the status route                 |
| `playlist-sync:last-result`           | Last sync report                                                            |
| `playlist-sync:run-requested`         | Manual run waiting for the next cron. Holds an optional source id.          |
| `playlist-sync:work:<source id>`      | Unfinished playlist. Tracks read, matches, and Spotify chunks written.      |
| `playlist-sync:youtube-quota`         | Local YouTube search and write counts for the Pacific day                   |
| `playlist-sync:oauth-state:…`         | Sign-in state. Expires after 10 minutes.                                    |
| `playlist-sync:match:…`               | Cached track matches                                                        |
| `apple-music:user-token`              | Music User Token, shared with the listening poll                            |

YouTube’s daily search and write caps are unchanged. A batch does not raise them.

## Routes

`/api/playlist-sync` is disallowed in `robots.txt`. Admin routes need:

```http
Authorization: Bearer <PLAYLIST_SYNC_ADMIN_SECRET>
```

The secret is compared in constant time. A wrong or missing bearer token is `401`. If the secret or `LOCATION_KV` is not set, the route is `503`. More than 30 admin requests in a minute is `429`.

The callback routes are browser redirects from Spotify or Google. They do not use the bearer secret. They check the `state` saved at start.

| Method | Path                                  | Who calls it                                                   |
| ------ | ------------------------------------- | -------------------------------------------------------------- |
| `POST` | `/api/playlist-sync/spotify/start`    | Admin. Returns a Spotify authorise URL.                        |
| `GET`  | `/api/playlist-sync/spotify/callback` | Spotify, after the account holder approves.                    |
| `POST` | `/api/playlist-sync/youtube/start`    | Admin. Returns a Google authorise URL.                         |
| `GET`  | `/api/playlist-sync/youtube/callback` | Google, after the account holder approves.                     |
| `POST` | `/api/playlist-sync/run`              | Admin. Queues a run and returns `202`. The cron does the sync. |
| `GET`  | `/api/playlist-sync/status`           | Admin. Mode, count, cursor, names, target ids.                 |

Authorise against `https://zacchary.me`. A preview deployment uses a different KV namespace, so a code granted there is not visible to production.

## Secrets

Set these with `wrangler secret put`. Do not commit the values. Names only:

- `PLAYLIST_SYNC_ADMIN_SECRET`
- `SPOTIFY_CLIENT_ID`
- `SPOTIFY_CLIENT_SECRET`
- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`
- `APPLE_MUSIC_TEAM_ID`
- `APPLE_MUSIC_KEY_ID`
- `APPLE_MUSIC_PRIVATE_KEY`

Library playlists also need the Music User Token already stored at `apple-music:user-token`. Locally that value can be `APPLE_MUSIC_USER_TOKEN`.

## One-time setup

### Spotify

Create a Spotify app that uses the Web API. Set the redirect URI to exactly:

`https://zacchary.me/api/playlist-sync/spotify/callback`

The site asks for `playlist-read-private`, `playlist-modify-private`, and `playlist-modify-public`.

### Google

Enable YouTube Data API v3. Create an OAuth client of type **Web application**. Set the redirect URI to exactly:

`https://zacchary.me/api/playlist-sync/youtube/callback`

On the consent screen choose **External**, and leave the publishing status on **Testing**. Add the Google account as a test user.

**Internal** fails with `org_internal` for Gmail accounts. Internal is only for people inside that Google Workspace organisation. A consumer Gmail account is outside it.

The site asks for `https://www.googleapis.com/auth/youtube`.

## Connect each service

```bash
curl -s -X POST \
  -H "Authorization: Bearer $PLAYLIST_SYNC_ADMIN_SECRET" \
  https://zacchary.me/api/playlist-sync/spotify/start

curl -s -X POST \
  -H "Authorization: Bearer $PLAYLIST_SYNC_ADMIN_SECRET" \
  https://zacchary.me/api/playlist-sync/youtube/start
```

Open the `url` in the JSON. Approve access. Stop when the page says the service is connected. The sign-in link lasts 10 minutes. Start again if it expires.

Status then shows `spotify.authorised` and `google.authorised` as true.

## Run a sync and read status

```bash
curl -s -X POST \
  -H "Authorization: Bearer $PLAYLIST_SYNC_ADMIN_SECRET" \
  https://zacchary.me/api/playlist-sync/run

curl -s \
  -H "Authorization: Bearer $PLAYLIST_SYNC_ADMIN_SECRET" \
  https://zacchary.me/api/playlist-sync/status
```

A run with an empty body answers `202` and `{ "queued": true, "nextScheduledRun": "<ISO-8601>" }`. `nextScheduledRun` is the next `0 */6 * * *` fire in UTC. Nothing is synced in that request, and no lock is taken. The cron copies the next batch. It does not walk the whole library in one go. Poll status for `queued`, `running`, `cursor`, and `lastResult`. `lastResult` and `cursor` update as each playlist finishes. A playlist that stops early has `deferred: true` and the cursor stays on it. The next cron continues that playlist, including Spotify chunks already written.

To queue one playlist without moving the cursor, post `{ "sourceId": "<id>" }`. The id is the slug or the hand-listed id from `sources` on the status payload. The response is still `202` and `{ "queued": true, "nextScheduledRun": "<ISO-8601>" }`. The next cron syncs that playlist. If it does not finish, the request flag stays so the following cron continues it. An empty body queues the normal batch, which the cron already runs, and that flag is cleared once the run has started.

Status includes:

- `mode` — `all-library` or `configured`
- `playlistsFound` — how many playlists are in `sources`
- `cursor` — the source id the next full run starts at, or null
- `queued` — true when a manual run is waiting for the cron
- `queuedSourceId` — the queued playlist id, or null for the normal batch
- `nextScheduledRun` — when the cron next fires, UTC
- `running` — true only while the cron holds the lock
- `sources` — each playlist’s `name`, `id`, `applePlaylistId`, `spotifyPlaylistId`, and `youtubePlaylistId`. `name` is the mirror title. Favourite Songs is listed as `Apple Music Favourites`. Every other name is the Apple Music title, unless a hand-listed source set one.

Until the first successful library read, `sources` is only the hand list. After that it is the stored library list, with any newer hand-listed playlist added. Target ids come from the hand list when set, otherwise from `playlist-sync:targets`.

`409` and `{ "queued": false }` mean a sync is already running. The cron uses the same batch and the same saved progress, and waits until the lock is released.

## YouTube quota

The default YouTube Data API project allows **100 `search.list` calls per day** (their own bucket, 1 unit each) and **10,000 units per day** for other methods. `videos.list`, used once per search to read duration, costs **1 unit**. Adding, removing, or reordering a playlist item costs **50 units**.

This sync keeps a local budget of **80 searches** and **8,000 write units** per Pacific day, so one run cannot exhaust the project. Cached tracks do not spend a search. A large first mirror therefore takes more than one day. YouTube order is applied only while write units remain (`partial: true` on the report). Membership is preferred over a perfect reorder when the budget runs out. A playlist item whose video YouTube no longer has (`videoNotFound`) is skipped, and the rest of that playlist is still written.

Tracks with no catalogue ISRC, karaoke or tribute uploads, and titles that differ by more than ten seconds of duration are left unmatched.

## Mirrors stay private

New Spotify playlists are created with `public: false`. New YouTube playlists are created with `privacyStatus: private`. The description says the playlist is a one-way copy and that Apple Music is the source of truth.

The sync does not delete a Spotify or YouTube playlist. If a playlist disappears from Apple Music, that run skips it. The mirror and the row in `playlist-sync:targets` stay. Tracks inside a mirror that is still syncing can still be removed, so the copy matches the Apple playlist.

## Config

`src/lib/playlist-sync/config.ts`

- `playlistSyncMode` — `"all-library"` (default) or `"configured"`. `configured` syncs only the hand list, and an empty hand list syncs nothing.
- `playlistSyncSources` — optional hand list. Each row needs a lowercase slug `id`, a `name`, and an `applePlaylistId` (`p.…` for a library playlist, `pl.…` for a catalogue playlist). Set `spotifyPlaylistId` or `youtubePlaylistId` to reuse a playlist that already exists. In `all-library` mode a hand-listed Apple id keeps that slug, name, and those target ids.
- `excludeApplePlaylistIds` — Apple ids left out of library discovery. A hand-listed source with the same id is still synced.

## Troubleshooting

- **Sign-in link expired.** The page says the link has expired or was already used. The state is missing, already consumed, or older than 10 minutes. Call the start route again and open the new URL.
- **`401` on an admin route.** The bearer token does not match `PLAYLIST_SYNC_ADMIN_SECRET`, or the header is missing. The body says `Unauthorised.`
- **`401` or `403` from Apple Music.** The Music User Token is missing, expired, or rejected. Renew it and store it at `apple-music:user-token`. Listing the library then returns nothing, those playlists are not updated, and existing mirrors stay. Status and the sync report say to renew the Music User Token.
- **`org_internal`.** Google’s consent screen is set to Internal, and the account is a consumer Gmail account. Switch the app to External, keep Testing, add the account as a test user, and start the connection again.
- **`access_denied`.** The account holder declined access, or the app is in Testing and that account is not a test user. Add the test user if needed, then start the connection again and approve access.
