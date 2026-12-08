/** Cloudflare cron: minute 0, every sixth hour. Production only. */
export const PLAYLIST_SYNC_CRON = "0 */6 * * *";

/**
 * YouTube Data API `search.list` has its own bucket of 100 calls per day
 * (1 unit each, as of June 2026). Leave a few calls for a manual sync.
 */
export const YOUTUBE_SEARCH_DAILY_LIMIT = 80;

/** `playlistItems` insert, update, and delete each cost 50 units. */
export const YOUTUBE_WRITE_UNIT_COST = 50;

/**
 * Other YouTube Data API methods share a default pool of 10,000 units per day.
 * Leave headroom so a sync cannot exhaust the project on its own.
 */
export const YOUTUBE_WRITE_DAILY_LIMIT = 8000;

/** Spotify accepts at most 100 playlist item URIs per write. */
export const SPOTIFY_WRITE_CHUNK = 100;

/** Spotify search `limit` maximum after the February 2026 API change. */
export const SPOTIFY_SEARCH_LIMIT = 10;

export const YOUTUBE_SEARCH_RESULTS = 5;

export const APPLE_PLAYLIST_PAGE_SIZE = 100;

/** Stop a runaway library-list `next` chain. 20 pages is 2,000 playlists. */
export const APPLE_PLAYLIST_MAX_PAGES = 20;

/**
 * Safety stop for one playlist's tracks. 250 pages is 25,000 tracks, which
 * covers a library playlist such as Favourite Songs. The run can still pause
 * earlier and continue on the next cron.
 */
export const APPLE_TRACK_MAX_PAGES = 250;

/** Spotify playlist item pages. 200 pages is 10,000 tracks. */
export const SPOTIFY_PLAYLIST_MAX_PAGES = 200;

/** Attempts for one Spotify write, including the first. */
export const SPOTIFY_WRITE_ATTEMPTS = 4;

/** First wait when Spotify does not send Retry-After. Later waits double. */
export const SPOTIFY_RETRY_BASE_MS = 500;

export const SPOTIFY_RETRY_MAX_MS = 8000;

export const CATALOG_ID_BATCH = 100;

export const NEGATIVE_MATCH_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

/** Overlapping runs wait until the previous sync releases the lock. */
export const SYNC_LOCK_TTL_MS = 15 * 60 * 1000;

/**
 * KV `expirationTtl` for the lock, in seconds. Cloudflare's minimum is 60.
 * A missed delete cannot block the next run after this.
 */
export const SYNC_LOCK_TTL_SECONDS = SYNC_LOCK_TTL_MS / 1000;

/**
 * Workers KV allows about one write to the same key each second. Puts and
 * deletes share that limit.
 */
export const KV_SAME_KEY_WRITE_GAP_MS = 1000;

/** Refresh the lock while a large playlist is still being mirrored. */
export const SYNC_LOCK_HEARTBEAT_MS = 60 * 1000;

/**
 * Stop a cron run before the platform cancels the scheduled handler.
 * Scheduled handlers are limited to about 15 minutes of wall time.
 */
export const SYNC_RUN_BUDGET_MS = 12 * 60 * 1000;

/** Save matched tracks on this stride so a stopped run can continue. */
export const PLAYLIST_MATCH_SAVE_EVERY = 25;

/**
 * Playlists mirrored on one all-library run. A large playlist can use the
 * whole run; the rest wait for later crons.
 */
export const PLAYLIST_SYNC_BATCH_SIZE = 5;

export const DURATION_CLOSE_MS = 3000;

export const DURATION_REJECT_MS = 10_000;

export const UNMATCHED_REPORT_LIMIT = 100;

export const STOREFRONT_MARKET = "AU";
