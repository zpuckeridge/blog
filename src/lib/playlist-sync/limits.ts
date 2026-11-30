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

/** Stop a runaway Apple Music `next` chain. 20 pages is 2,000 tracks. */
export const APPLE_PLAYLIST_MAX_PAGES = 20;

export const CATALOG_ID_BATCH = 100;

export const NEGATIVE_MATCH_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

/** Overlapping cron and manual runs wait until the previous sync is finished. */
export const SYNC_LOCK_TTL_MS = 15 * 60 * 1000;

/**
 * Playlists mirrored on one all-library run. A small batch stays inside the
 * lock above and the Workers outbound request limit.
 */
export const PLAYLIST_SYNC_BATCH_SIZE = 5;

export const DURATION_CLOSE_MS = 3000;

export const DURATION_REJECT_MS = 10_000;

export const UNMATCHED_REPORT_LIMIT = 100;

export const STOREFRONT_MARKET = "AU";
