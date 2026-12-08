export interface PlaylistSyncSource {
  /** Apple Music library id (`p.…`) or catalogue playlist id (`pl.…`). */
  applePlaylistId: string;
  /** Stable slug. Used as the KV key for created target playlists. */
  id: string;
  /** Title used when creating a missing Spotify or YouTube playlist. */
  name: string;
  /** Existing Spotify playlist id. Omit to create a private playlist. */
  spotifyPlaylistId?: string;
  /** Existing YouTube playlist id. Omit to create a private playlist. */
  youtubePlaylistId?: string;
}

export interface SourceTrack {
  album: string | null;
  appleId: string;
  artist: string;
  catalogId: string | null;
  durationMs: number | null;
  isrc: string | null;
  title: string;
}

export interface MatchCandidate {
  artist: string;
  durationMs: number | null;
  id: string;
  isrc: string | null;
  officialAudio: boolean;
  title: string;
}

export interface CachedMatch {
  cachedAt: number;
  retryAfter: number | null;
  serviceTrackId: string | null;
}

export type PlaylistTargets = Record<
  string,
  {
    spotifyPlaylistId?: string;
    youtubePlaylistId?: string;
  }
>;

export interface YoutubeQuotaState {
  day: string;
  searches: number;
  writeUnits: number;
}

export interface UnmatchedTrack {
  appleId: string;
  artist: string;
  isrc: string | null;
  reason: string;
  title: string;
}

export interface ServiceSyncResult {
  added: number;
  auth: "missing" | "ok" | "rejected";
  error: string | null;
  partial: boolean;
  playlistId: string | null;
  removed: number;
  /** True when the mirror was left unchanged because every track was unmatched. */
  skippedWipe: boolean;
  unmatched: UnmatchedTrack[];
  unmatchedCount: number;
  wrote: boolean;
}

export interface PlaylistSyncResult {
  appleCount: number;
  appleError: string | null;
  appleTruncated: boolean;
  /** True when this playlist continues on a later cron run. */
  deferred: boolean;
  id: string;
  name: string;
  spotify: ServiceSyncResult;
  youtube: ServiceSyncResult;
}

/** In-progress mirror for one playlist. The next cron continues from here. */
export interface PlaylistWork {
  appleComplete: boolean;
  appleNext: string | null;
  applePlaylistId: string;
  appleTruncated: boolean;
  catalogPending: boolean;
  matchedThrough: number;
  sourceId: string;
  spotifyDone: boolean;
  spotifyIds: string[];
  spotifyUnmatched: UnmatchedTrack[];
  spotifyUnmatchedCount: number;
  spotifyWritten: number;
  tracks: SourceTrack[];
  updatedAt: number;
  youtubeDone: boolean;
  youtubeIds: string[];
  youtubeUnmatched: UnmatchedTrack[];
  youtubeUnmatchedCount: number;
}

export interface PlaylistSyncReport {
  finishedAt: number;
  invalidSources: string[];
  lockSkipped: boolean;
  playlists: PlaylistSyncResult[];
  startedAt: number;
}

export interface OauthStateRecord {
  createdAt: number;
  provider: "spotify" | "youtube";
  redirectUri: string;
}

export interface KvWriteOptions {
  /** Seconds until KV removes the key. Cloudflare requires at least 60. */
  expirationTtl?: number;
}

export interface PlaylistSyncKv {
  delete: (key: string) => Promise<void>;
  get: (key: string) => Promise<string | null>;
  put: (key: string, value: string, options?: KvWriteOptions) => Promise<void>;
}
