# Playlist sync

Apple Music is the source of truth. The site copies playlists to private Spotify and YouTube Music playlists. It adds and removes tracks inside a mirror so the copy matches Apple. It never deletes the Spotify or YouTube playlist itself.

## Architecture

Each run reads playlists from Apple Music and writes the matched tracks to Spotify and YouTube Music.

- **Source.** In `all-library` mode (the default) the run lists every playlist in the Apple Music library, including editorial playlists saved to the library. Hand-listed rows in `playlistSyncSources` still apply and win when the Apple id is the same.
- **Targets.** Spotify and YouTube Music. A missing target is created as a private playlist on the first sync that has a matched track. The new id is stored in KV and reused.
- **Cron.** `0 */6 * * *`, every six hours, on production only. Preview deployments do not run it.
- **Batch.** `all-library` syncs about five playlists per run, then stops. A full pass of a large library takes several runs. One playlist at a time can still be requested with `sourceId`.
- **Cursor.** KV key `playlist-sync:cursor` stores the source id the next full run starts at. It moves forward after each playlist in the batch, not only at the end. The last batch in a cycle can be shorter than five. The cursor then returns to the first playlist. A playlist that has left Apple Music is skipped. Its mirror and its KV target are left in place.
- **Lock.** `playlist-sync:lock` lasts 15 minutes. The run route takes it, starts the batch, and returns straight away. A second cron or manual run waits it out (`409` from the run route). The lock is released when the batch finishes or throws. If the platform stops the background work first, the lock expires on its own. The batch size keeps a run inside that lock and inside the Workers outbound request limit.
- **Progress.** After each playlist the batch writes `playlist-sync:last-result` and, for a full run, `playlist-sync:cursor`. A run that is cut off keeps the playlists it finished. The next run continues from the saved cursor.
- **Slug.** A discovered playlist gets a stable lowercase id: the first 32 hex characters of the SHA-256 of its Apple id. Renaming the playlist in Apple Music does not change the id. A hand-listed source keeps its own id.

Other KV keys in `LOCATION_KV`:

| Key                                   | What it holds                                                               |
| ------------------------------------- | --------------------------------------------------------------------------- |
| `playlist-sync:spotify:refresh-token` | Spotify refresh token                                                       |
| `playlist-sync:youtube:refresh-token` | Google refresh token                                                        |
| `playlist-sync:targets`               | Created Spotify and YouTube playlist ids, keyed by source id. Never pruned. |
| `playlist-sync:library`               | Last library list (id, name, Apple id) for the status route                 |
| `playlist-sync:last-result`           | Last sync report                                                            |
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

| Method | Path                                  | Who calls it                                                                    |
| ------ | ------------------------------------- | ------------------------------------------------------------------------------- |
| `POST` | `/api/playlist-sync/spotify/start`    | Admin. Returns a Spotify authorise URL.                                         |
| `GET`  | `/api/playlist-sync/spotify/callback` | Spotify, after the account holder approves.                                     |
| `POST` | `/api/playlist-sync/youtube/start`    | Admin. Returns a Google authorise URL.                                          |
| `GET`  | `/api/playlist-sync/youtube/callback` | Google, after the account holder approves.                                      |
| `POST` | `/api/playlist-sync/run`              | Admin. Takes the lock and returns `202`. The batch continues in the background. |
| `GET`  | `/api/playlist-sync/status`           | Admin. Mode, count, cursor, names, target ids.                                  |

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

A run with an empty body answers `202` and `{ "started": true }` as soon as the lock is taken. The next batch of about five playlists continues in the background. It does not walk the whole library in that request. Poll status for `running`, `cursor`, and `lastResult`. `lastResult` and `cursor` update after each playlist, so a batch that stops early still leaves what it finished.

To sync one playlist without moving the cursor, post `{ "sourceId": "<id>" }`. That run is backgrounded the same way. The id is the slug or the hand-listed id from `sources` on the status payload. The response is still `202` and `{ "started": true }`.

Status includes:

- `mode` — `all-library` or `configured`
- `playlistsFound` — how many playlists are in `sources`
- `cursor` — the source id the next full run starts at, or null
- `sources` — each playlist’s `name`, `id`, `applePlaylistId`, `spotifyPlaylistId`, and `youtubePlaylistId`

Until the first successful library read, `sources` is only the hand list. After that it is the stored library list, with any newer hand-listed playlist added. Target ids come from the hand list when set, otherwise from `playlist-sync:targets`.

`409` and `{ "started": false }` mean a sync is already running. The cron uses the same batch, including the save after each playlist, and waits for it to finish.

## YouTube quota

The default YouTube Data API project allows **100 `search.list` calls per day** (their own bucket, 1 unit each) and **10,000 units per day** for other methods. `videos.list`, used once per search to read duration, costs **1 unit**. Adding, removing, or reordering a playlist item costs **50 units**.

This sync keeps a local budget of **80 searches** and **8,000 write units** per Pacific day, so one run cannot exhaust the project. Cached tracks do not spend a search. A large first mirror therefore takes more than one day. YouTube order is applied only while write units remain (`partial: true` on the report). Membership is preferred over a perfect reorder when the budget runs out.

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
