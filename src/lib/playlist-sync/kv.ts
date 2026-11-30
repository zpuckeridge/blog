import {
  asFiniteNumber,
  asRecord,
  asString,
  parseJson,
  sha256Hex,
} from "@/lib/playlist-sync/http";
import { NEGATIVE_MATCH_TTL_MS } from "@/lib/playlist-sync/limits";
import { normaliseArtist, normaliseTitle } from "@/lib/playlist-sync/normalise";
import type {
  CachedMatch,
  OauthStateRecord,
  PlaylistSyncKv,
  PlaylistSyncReport,
  PlaylistSyncSource,
  PlaylistTargets,
  SourceTrack,
  YoutubeQuotaState,
} from "@/lib/playlist-sync/types";

export const SPOTIFY_REFRESH_KEY = "playlist-sync:spotify:refresh-token";
export const YOUTUBE_REFRESH_KEY = "playlist-sync:youtube:refresh-token";
export const TARGETS_KEY = "playlist-sync:targets";
export const LAST_RESULT_KEY = "playlist-sync:last-result";
export const QUOTA_KEY = "playlist-sync:youtube-quota";
export const LOCK_KEY = "playlist-sync:lock";
export const CURSOR_KEY = "playlist-sync:cursor";
export const LIBRARY_KEY = "playlist-sync:library";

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
