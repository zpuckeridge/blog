import {
  asFiniteNumber,
  asRecord,
  asString,
  parseJson,
  sha256Hex,
} from "@/lib/playlist-sync/http";
import {
  NEGATIVE_MATCH_TTL_MS,
  SYNC_LOCK_TTL_MS,
} from "@/lib/playlist-sync/limits";
import { normaliseArtist, normaliseTitle } from "@/lib/playlist-sync/normalise";
import type {
  CachedMatch,
  OauthStateRecord,
  PlaylistSyncKv,
  PlaylistSyncReport,
  PlaylistSyncSource,
  PlaylistTargets,
  PlaylistWork,
  SourceTrack,
  UnmatchedTrack,
  YoutubeQuotaState,
} from "@/lib/playlist-sync/types";

export const SPOTIFY_REFRESH_KEY = "playlist-sync:spotify:refresh-token";
export const YOUTUBE_REFRESH_KEY = "playlist-sync:youtube:refresh-token";
export const TARGETS_KEY = "playlist-sync:targets";
export const LAST_RESULT_KEY = "playlist-sync:last-result";
export const QUOTA_KEY = "playlist-sync:youtube-quota";
export const LOCK_KEY = "playlist-sync:lock";
export const RUN_REQUEST_KEY = "playlist-sync:run-requested";
export const CURSOR_KEY = "playlist-sync:cursor";
export const LIBRARY_KEY = "playlist-sync:library";

const WORK_KEY_PREFIX = "playlist-sync:work:";

export const workKey = (sourceId: string): string =>
  `${WORK_KEY_PREFIX}${sourceId}`;

const OAUTH_STATE_PREFIX = "playlist-sync:oauth-state:";

export const oauthStateKey = (state: string): string =>
  `${OAUTH_STATE_PREFIX}${state}`;

export const logicalMatchKey = (
  service: "spotify" | "youtube",
  track: Pick<SourceTrack, "artist" | "durationMs" | "isrc" | "title">,
  kind: "fuzzy" | "isrc"
): string | null => {
  if (kind === "isrc") {
    return track.isrc ? `${service}:isrc:${track.isrc}` : null;
  }

  const duration =
    track.durationMs === null
      ? "na"
      : String(Math.round(track.durationMs / 1000));
  return `${service}:text:${normaliseTitle(track.title)}|${normaliseArtist(track.artist)}|${duration}`;
};

export const matchStorageKey = async (logicalKey: string): Promise<string> => {
  const hex = await sha256Hex(logicalKey);
  return `playlist-sync:match:${hex.slice(0, 32)}`;
};

export const parseCachedMatch = (raw: string | null): CachedMatch | null => {
  const record = asRecord(parseJson(raw));
  if (!record) {
    return null;
  }

  const cachedAt = asFiniteNumber(record.cachedAt);
  if (cachedAt === null) {
    return null;
  }

  const serviceTrackId = asString(record.serviceTrackId);
  const retryAfter = asFiniteNumber(record.retryAfter);
  return {
    cachedAt,
    retryAfter,
    serviceTrackId,
  };
};

export const freshCachedMatch = (
  cached: CachedMatch | null,
  now: number
): CachedMatch | null => {
  if (!cached) {
    return null;
  }

  if (cached.serviceTrackId) {
    return cached;
  }

  if (cached.retryAfter !== null && now >= cached.retryAfter) {
    return null;
  }

  return cached;
};

export const positiveMatch = (id: string, now: number): CachedMatch => ({
  cachedAt: now,
  retryAfter: null,
  serviceTrackId: id,
});

export const negativeMatch = (now: number): CachedMatch => ({
  cachedAt: now,
  retryAfter: now + NEGATIVE_MATCH_TTL_MS,
  serviceTrackId: null,
});

export const readMatch = async (
  kv: PlaylistSyncKv,
  memory: Map<string, CachedMatch>,
  logicalKey: string | null
): Promise<CachedMatch | null> => {
  if (!logicalKey) {
    return null;
  }

  const key = await matchStorageKey(logicalKey);
  const memorised = memory.get(key);
  if (memorised) {
    return memorised;
  }

  const parsed = parseCachedMatch(await kv.get(key));
  if (parsed) {
    memory.set(key, parsed);
  }

  return parsed;
};

export const writeMatch = async (
  kv: PlaylistSyncKv,
  memory: Map<string, CachedMatch>,
  logicalKey: string | null,
  match: CachedMatch
): Promise<void> => {
  if (!logicalKey) {
    return;
  }

  const key = await matchStorageKey(logicalKey);
  memory.set(key, match);
  await kv.put(key, JSON.stringify(match));
};

export const parseTargets = (raw: string | null): PlaylistTargets => {
  const record = asRecord(parseJson(raw));
  if (!record) {
    return {};
  }

  const targets: PlaylistTargets = {};
  for (const [sourceId, value] of Object.entries(record)) {
    const entry = asRecord(value);
    if (!entry) {
      continue;
    }

    const spotifyPlaylistId = asString(entry.spotifyPlaylistId) ?? undefined;
    const youtubePlaylistId = asString(entry.youtubePlaylistId) ?? undefined;
    if (spotifyPlaylistId || youtubePlaylistId) {
      targets[sourceId] = { spotifyPlaylistId, youtubePlaylistId };
    }
  }

  return targets;
};

export const parseQuota = (raw: string | null): YoutubeQuotaState => {
  const record = asRecord(parseJson(raw));
  const day = asString(record?.day) ?? "";
  return {
    day,
    searches: Math.max(0, Math.trunc(asFiniteNumber(record?.searches) ?? 0)),
    writeUnits: Math.max(
      0,
      Math.trunc(asFiniteNumber(record?.writeUnits) ?? 0)
    ),
  };
};

export const parseOauthState = (
  raw: string | null
): OauthStateRecord | null => {
  const record = asRecord(parseJson(raw));
  const provider = record?.provider;
  const redirectUri = asString(record?.redirectUri);
  const createdAt = asFiniteNumber(record?.createdAt);
  if (
    (provider !== "spotify" && provider !== "youtube") ||
    !redirectUri ||
    createdAt === null
  ) {
    return null;
  }

  return { createdAt, provider, redirectUri };
};

export const parseSyncReport = (
  raw: string | null
): PlaylistSyncReport | null => {
  const record = asRecord(parseJson(raw));
  if (!record || !Array.isArray(record.playlists)) {
    return null;
  }

  const startedAt = asFiniteNumber(record.startedAt);
  const finishedAt = asFiniteNumber(record.finishedAt);
  if (startedAt === null || finishedAt === null) {
    return null;
  }

  return {
    finishedAt,
    invalidSources: Array.isArray(record.invalidSources)
      ? record.invalidSources.filter(
          (item): item is string => typeof item === "string"
        )
      : [],
    lockSkipped: record.lockSkipped === true,
    playlists: record.playlists as PlaylistSyncReport["playlists"],
    startedAt,
  };
};

export interface SyncLockRecord {
  owner: string | null;
  startedAt: number;
}

export const parseLock = (raw: string | null): SyncLockRecord | null => {
  const record = asRecord(parseJson(raw));
  const startedAt = asFiniteNumber(record?.startedAt);
  if (startedAt === null) {
    return null;
  }

  return { owner: asString(record?.owner), startedAt };
};

export const lockIsActive = (
  existing: SyncLockRecord | null,
  now: number
): boolean => Boolean(existing && now - existing.startedAt < SYNC_LOCK_TTL_MS);

export interface RunRequest {
  requestedAt: number;
  sourceId: string | null;
}

export const parseRunRequest = (raw: string | null): RunRequest | null => {
  const record = asRecord(parseJson(raw));
  const requestedAt = asFiniteNumber(record?.requestedAt);
  if (requestedAt === null) {
    return null;
  }

  return { requestedAt, sourceId: asString(record?.sourceId) };
};

const asBoolean = (value: unknown): boolean | null =>
  typeof value === "boolean" ? value : null;

const wholeNumber = (value: unknown): number | null => {
  const parsed = asFiniteNumber(value);
  if (parsed === null || parsed < 0) {
    return null;
  }

  return Math.trunc(parsed);
};

const parseSourceTrack = (value: unknown): SourceTrack | null => {
  const record = asRecord(value);
  const appleId = asString(record?.appleId);
  const artist = asString(record?.artist);
  const title = asString(record?.title);
  if (!appleId || !artist || !title) {
    return null;
  }

  return {
    album: asString(record?.album),
    appleId,
    artist,
    catalogId: asString(record?.catalogId),
    durationMs: asFiniteNumber(record?.durationMs),
    isrc: asString(record?.isrc),
    title,
  };
};

const parseUnmatched = (value: unknown): UnmatchedTrack | null => {
  const record = asRecord(value);
  const appleId = asString(record?.appleId);
  const artist = asString(record?.artist);
  const reason = asString(record?.reason);
  const title = asString(record?.title);
  if (!appleId || !artist || !reason || !title) {
    return null;
  }

  return {
    appleId,
    artist,
    isrc: asString(record?.isrc),
    reason,
    title,
  };
};

const parseStringList = (value: unknown): string[] | null => {
  if (!Array.isArray(value)) {
    return null;
  }

  const ids: string[] = [];
  for (const item of value) {
    const id = asString(item);
    if (!id) {
      return null;
    }

    ids.push(id);
  }

  return ids;
};

const parseTrackList = (value: unknown): SourceTrack[] | null => {
  if (!Array.isArray(value)) {
    return null;
  }

  const tracks: SourceTrack[] = [];
  for (const item of value) {
    const track = parseSourceTrack(item);
    if (!track) {
      return null;
    }

    tracks.push(track);
  }

  return tracks;
};

const parseUnmatchedList = (value: unknown): UnmatchedTrack[] | null => {
  if (!Array.isArray(value)) {
    return null;
  }

  const unmatched: UnmatchedTrack[] = [];
  for (const item of value) {
    const track = parseUnmatched(item);
    if (!track) {
      return null;
    }

    unmatched.push(track);
  }

  return unmatched;
};

interface WorkHead {
  appleComplete: boolean;
  applePlaylistId: string;
  appleTruncated: boolean;
  catalogPending: boolean;
  matchedThrough: number;
  sourceId: string;
  updatedAt: number;
}

interface ServiceWork {
  done: boolean;
  ids: string[];
  unmatched: UnmatchedTrack[];
  unmatchedCount: number;
  written: number;
}

const parseWorkHead = (record: Record<string, unknown>): WorkHead | null => {
  const appleComplete = asBoolean(record.appleComplete);
  const applePlaylistId = asString(record.applePlaylistId);
  const appleTruncated = asBoolean(record.appleTruncated);
  const catalogPending = asBoolean(record.catalogPending);
  const matchedThrough = wholeNumber(record.matchedThrough);
  const sourceId = asString(record.sourceId);
  const updatedAt = asFiniteNumber(record.updatedAt);
  if (
    appleComplete === null ||
    !applePlaylistId ||
    appleTruncated === null ||
    catalogPending === null ||
    matchedThrough === null ||
    !sourceId ||
    updatedAt === null
  ) {
    return null;
  }

  return {
    appleComplete,
    applePlaylistId,
    appleTruncated,
    catalogPending,
    matchedThrough,
    sourceId,
    updatedAt,
  };
};

const parseServiceWork = (
  record: Record<string, unknown>,
  service: "spotify" | "youtube"
): ServiceWork | null => {
  const done = asBoolean(record[`${service}Done`]);
  const ids = parseStringList(record[`${service}Ids`]);
  const unmatched = parseUnmatchedList(record[`${service}Unmatched`]);
  const unmatchedCount = wholeNumber(record[`${service}UnmatchedCount`]);
  const written =
    service === "spotify" ? wholeNumber(record.spotifyWritten) : 0;
  if (
    done === null ||
    !ids ||
    !unmatched ||
    unmatchedCount === null ||
    written === null
  ) {
    return null;
  }

  return { done, ids, unmatched, unmatchedCount, written };
};

export const parsePlaylistWork = (raw: string | null): PlaylistWork | null => {
  const record = asRecord(parseJson(raw));
  if (!record) {
    return null;
  }

  const head = parseWorkHead(record);
  const spotify = parseServiceWork(record, "spotify");
  const youtube = parseServiceWork(record, "youtube");
  const tracks = parseTrackList(record.tracks);
  if (!head || !spotify || !youtube || !tracks) {
    return null;
  }

  return {
    ...head,
    appleNext: asString(record.appleNext),
    spotifyDone: spotify.done,
    spotifyIds: spotify.ids,
    spotifyUnmatched: spotify.unmatched,
    spotifyUnmatchedCount: spotify.unmatchedCount,
    spotifyWritten: spotify.written,
    tracks,
    youtubeDone: youtube.done,
    youtubeIds: youtube.ids,
    youtubeUnmatched: youtube.unmatched,
    youtubeUnmatchedCount: youtube.unmatchedCount,
  };
};

/** Source id the next all-library batch starts at. Null starts at the top. */
export const parseCursor = (raw: string | null): string | null =>
  asString(asRecord(parseJson(raw))?.nextId);

const sourceFromSnapshot = (value: unknown): PlaylistSyncSource | null => {
  const record = asRecord(value);
  const id = asString(record?.id);
  const name = asString(record?.name);
  const applePlaylistId = asString(record?.applePlaylistId);
  if (!id || !name || !applePlaylistId) {
    return null;
  }

  return {
    applePlaylistId,
    id,
    name,
    spotifyPlaylistId: asString(record?.spotifyPlaylistId) ?? undefined,
    youtubePlaylistId: asString(record?.youtubePlaylistId) ?? undefined,
  };
};

export interface LibrarySnapshot {
  found: number;
  playlists: PlaylistSyncSource[];
}

export const parseLibrarySnapshot = (
  raw: string | null
): LibrarySnapshot | null => {
  const record = asRecord(parseJson(raw));
  if (!record || !Array.isArray(record.playlists)) {
    return null;
  }

  const playlists: PlaylistSyncSource[] = [];
  for (const value of record.playlists) {
    const source = sourceFromSnapshot(value);
    if (source) {
      playlists.push(source);
    }
  }

  return { found: playlists.length, playlists };
};
