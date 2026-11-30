import { createAppleMusicDeveloperToken } from "@/lib/apple-music-developer-token";
import type { AppleMusicSigningEnv } from "@/lib/apple-music-developer-token";
import { APPLE_MUSIC_USER_TOKEN_KV_KEY } from "@/lib/apple-music-kv";
import { fetchApplePlaylistTracks } from "@/lib/playlist-sync/apple-playlist";
import { readPlaylistSyncSources } from "@/lib/playlist-sync/config";
import { isYoutubeQuotaError } from "@/lib/playlist-sync/http";
import {
  LAST_RESULT_KEY,
  LOCK_KEY,
  parseLock,
  parseQuota,
  parseTargets,
  QUOTA_KEY,
  TARGETS_KEY,
} from "@/lib/playlist-sync/kv";
import {
  SYNC_LOCK_TTL_MS,
  UNMATCHED_REPORT_LIMIT,
  YOUTUBE_SEARCH_DAILY_LIMIT,
} from "@/lib/playlist-sync/limits";
import {
  emptyServiceResult,
  mirrorSpotify,
  mirrorYoutube,
} from "@/lib/playlist-sync/mirror";
import { createOauthState } from "@/lib/playlist-sync/oauth";
import {
  quotaForDay,
  takeYoutubeSearch,
  takeYoutubeWrites,
  youtubeQuotaDay,
} from "@/lib/playlist-sync/quota";
import { resolveServiceTrack } from "@/lib/playlist-sync/resolve-match";
import type { MatchSearchResult } from "@/lib/playlist-sync/resolve-match";
import {
  searchSpotifyTracks,
  spotifyFuzzyQuery,
  spotifyIsrcQuery,
} from "@/lib/playlist-sync/spotify-api";
import {
  authoriseSpotify,
  authoriseYoutube,
} from "@/lib/playlist-sync/sync-auth";
import type { ServiceAuth } from "@/lib/playlist-sync/sync-auth";
import type {
  CachedMatch,
  PlaylistSyncKv,
  PlaylistSyncReport,
  PlaylistSyncResult,
  PlaylistSyncSource,
  PlaylistTargets,
  ServiceSyncResult,
  SourceTrack,
  UnmatchedTrack,
  YoutubeQuotaState,
} from "@/lib/playlist-sync/types";
import { searchYoutubeTracks } from "@/lib/playlist-sync/youtube-api";

export interface PlaylistSyncEnv extends AppleMusicSigningEnv {
  APPLE_MUSIC_USER_TOKEN?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  SPOTIFY_CLIENT_ID?: string;
  SPOTIFY_CLIENT_SECRET?: string;
}

interface SyncBag {
  developerToken: string | null;
  kv: PlaylistSyncKv;
  lockOwner: string;
  memory: Map<string, CachedMatch>;
  musicUserToken: string | null;
  now: number;
  quota: YoutubeQuotaState;
  quotaDay: string;
  targets: PlaylistTargets;
}

const NO_SPOTIFY = "No Spotify match.";
const NO_YOUTUBE = "No YouTube Music match.";
const YOUTUBE_LATER = "YouTube search quota is reserved for a later sync.";

const errorMessage = (error: unknown, fallback: string): string =>
  error instanceof Error ? error.message : fallback;

const unmatchedFrom = (track: SourceTrack, reason: string): UnmatchedTrack => ({
  appleId: track.appleId,
  artist: track.artist,
  isrc: track.isrc,
  reason,
  title: track.title,
});

const authResult = (auth: ServiceAuth): ServiceSyncResult => ({
  ...emptyServiceResult(auth.auth),
  error: auth.error,
});

const failedService = (
  auth: ServiceAuth,
  error: unknown,
  unmatched: readonly UnmatchedTrack[]
): ServiceSyncResult => ({
  ...emptyServiceResult(auth.auth),
  error: errorMessage(error, "Sync failed."),
  unmatched: unmatched.slice(0, UNMATCHED_REPORT_LIMIT),
  unmatchedCount: unmatched.length,
});

const lockHeld = (
  existing: ReturnType<typeof parseLock>,
  now: number
): boolean => Boolean(existing && now - existing.startedAt < SYNC_LOCK_TTL_MS);

const acquireLock = async (
  kv: PlaylistSyncKv,
  now: number
): Promise<string | null> => {
  const existing = parseLock(await kv.get(LOCK_KEY));
  if (lockHeld(existing, now)) {
    return null;
  }

  const owner = createOauthState();
  await kv.put(LOCK_KEY, JSON.stringify({ owner, startedAt: now }));
  const verify = parseLock(await kv.get(LOCK_KEY));
  if (verify?.owner !== owner) {
    return null;
  }

  return owner;
};

const renewLock = async (
  kv: PlaylistSyncKv,
  owner: string,
  now: number
): Promise<void> => {
  const existing = parseLock(await kv.get(LOCK_KEY));
  if (existing?.owner !== owner) {
    return;
  }

  await kv.put(LOCK_KEY, JSON.stringify({ owner, startedAt: now }));
};

const releaseLock = async (
  kv: PlaylistSyncKv,
  owner: string
): Promise<void> => {
  const existing = parseLock(await kv.get(LOCK_KEY));
  if (existing?.owner === owner) {
    await kv.delete(LOCK_KEY);
  }
};

const persistQuota = (bag: SyncBag): Promise<void> =>
  bag.kv.put(QUOTA_KEY, JSON.stringify(bag.quota));

const searchSpotify = (
  token: string,
  track: SourceTrack,
  mode: "fuzzy" | "isrc"
): Promise<MatchSearchResult> => {
  if (mode === "isrc" && track.isrc) {
    return searchSpotifyTracks(token, spotifyIsrcQuery(track.isrc));
  }

  return searchSpotifyTracks(
    token,
    spotifyFuzzyQuery(track.title, track.artist)
  );
};

const searchYoutube = async (
  bag: SyncBag,
  token: string,
  track: SourceTrack
): Promise<MatchSearchResult> => {
  const taken = takeYoutubeSearch(bag.quota, bag.quotaDay);
  if (!taken.allowed) {
    bag.quota = taken.quota;
    return "quota";
  }

  bag.quota = taken.quota;
  try {
    const matches = await searchYoutubeTracks(token, track.title, track.artist);
    if (matches.length > 0) {
      const writes = takeYoutubeWrites(bag.quota, bag.quotaDay, 1);
      if (writes.allowed) {
        bag.quota = writes.quota;
      }
    }
    return matches;
  } catch (error) {
    if (isYoutubeQuotaError(error)) {
      bag.quota = {
        ...quotaForDay(bag.quota, bag.quotaDay),
        searches: YOUTUBE_SEARCH_DAILY_LIMIT,
      };
      return "quota";
    }

    throw error;
  }
};

interface MatchLists {
  spotifyIds: string[];
  spotifyUnmatched: UnmatchedTrack[];
  youtubeIds: string[];
  youtubeUnmatched: UnmatchedTrack[];
}

const matchSpotifyTrack = async (
  bag: SyncBag,
  track: SourceTrack,
  spotify: ServiceAuth,
  lists: MatchLists
): Promise<void> => {
  if (!spotify.token) {
    return;
  }

  const { token } = spotify;
  const resolved = await resolveServiceTrack(
    bag.kv,
    bag.memory,
    "spotify",
    track,
    bag.now,
    (mode) => searchSpotify(token, track, mode)
  );
  if (resolved.id) {
    lists.spotifyIds.push(resolved.id);
    return;
  }

  lists.spotifyUnmatched.push(unmatchedFrom(track, NO_SPOTIFY));
};

const matchYoutubeTrack = async (
  bag: SyncBag,
  track: SourceTrack,
  youtube: ServiceAuth,
  lists: MatchLists
): Promise<void> => {
  if (!youtube.token) {
    return;
  }

  const { token } = youtube;
  const resolved = await resolveServiceTrack(
    bag.kv,
    bag.memory,
    "youtube",
    track,
    bag.now,
    () => searchYoutube(bag, token, track)
  );
  if (resolved.id) {
    lists.youtubeIds.push(resolved.id);
    return;
  }

  const reason = resolved.reason === "quota" ? YOUTUBE_LATER : NO_YOUTUBE;
  lists.youtubeUnmatched.push(unmatchedFrom(track, reason));
};

const matchFrom = async (
  bag: SyncBag,
  tracks: readonly SourceTrack[],
  index: number,
  spotify: ServiceAuth,
  youtube: ServiceAuth,
  lists: MatchLists
): Promise<MatchLists> => {
  const track = tracks[index];
  if (!track) {
    return lists;
  }

  await matchSpotifyTrack(bag, track, spotify, lists);
  await matchYoutubeTrack(bag, track, youtube, lists);
  return matchFrom(bag, tracks, index + 1, spotify, youtube, lists);
};

const matchServices = (
  bag: SyncBag,
  tracks: readonly SourceTrack[],
  spotify: ServiceAuth,
  youtube: ServiceAuth
): Promise<MatchLists> =>
  matchFrom(bag, tracks, 0, spotify, youtube, {
    spotifyIds: [],
    spotifyUnmatched: [],
    youtubeIds: [],
    youtubeUnmatched: [],
  });

const syncSource = async (
  bag: SyncBag,
  source: PlaylistSyncSource,
  spotify: ServiceAuth,
  youtube: ServiceAuth
): Promise<PlaylistSyncResult> => {
  const result: PlaylistSyncResult = {
    appleCount: 0,
    appleError: null,
    appleTruncated: false,
    id: source.id,
    name: source.name,
    spotify: authResult(spotify),
    youtube: authResult(youtube),
  };

  if (!bag.developerToken) {
    result.appleError = "Apple Music signing secrets are not configured.";
    return result;
  }

  let read: Awaited<ReturnType<typeof fetchApplePlaylistTracks>>;
  try {
    read = await fetchApplePlaylistTracks(
      bag.developerToken,
      bag.musicUserToken,
      source.applePlaylistId
    );
  } catch (error) {
    result.appleError = errorMessage(error, "Apple Music could not be read.");
    return result;
  }

  if (!read) {
    result.appleError =
      "Apple Music could not be read. Renew the Music User Token.";
    return result;
  }

  result.appleCount = read.tracks.length;
  result.appleTruncated = read.truncated;
  let matched: Awaited<ReturnType<typeof matchServices>>;
  try {
    matched = await matchServices(bag, read.tracks, spotify, youtube);
  } catch (error) {
    result.spotify = failedService(spotify, error, []);
    result.youtube = failedService(youtube, error, []);
    await persistQuota(bag);
    return result;
  }

  await persistQuota(bag);

  if (spotify.token) {
    try {
      result.spotify = await mirrorSpotify(
        bag.kv,
        bag.targets,
        source,
        spotify.token,
        matched.spotifyIds,
        matched.spotifyUnmatched
      );
    } catch (error) {
      result.spotify = failedService(spotify, error, matched.spotifyUnmatched);
    }
  }

  if (youtube.token) {
    try {
      const mirrored = await mirrorYoutube(
        bag.kv,
        bag.targets,
        source,
        youtube.token,
        matched.youtubeIds,
        matched.youtubeUnmatched,
        bag.quota,
        bag.quotaDay
      );
      bag.quota = mirrored.quota;
      result.youtube = mirrored.result;
    } catch (error) {
      result.youtube = failedService(youtube, error, matched.youtubeUnmatched);
    }
  }

  await persistQuota(bag);
  return result;
};

const syncSources = async (
  bag: SyncBag,
  selected: readonly PlaylistSyncSource[],
  index: number,
  spotify: ServiceAuth,
  youtube: ServiceAuth,
  playlists: PlaylistSyncResult[]
): Promise<PlaylistSyncResult[]> => {
  const source = selected[index];
  if (!source) {
    return playlists;
  }

  await renewLock(bag.kv, bag.lockOwner, Date.now());
  playlists.push(await syncSource(bag, source, spotify, youtube));
  return syncSources(bag, selected, index + 1, spotify, youtube, playlists);
};

const blankReport = (
  startedAt: number,
  invalidSources: string[],
  lockSkipped: boolean
): PlaylistSyncReport => ({
  finishedAt: Date.now(),
  invalidSources,
  lockSkipped,
  playlists: [],
  startedAt,
});

export const syncPlaylists = async (
  kv: PlaylistSyncKv,
  env: PlaylistSyncEnv,
  now = Date.now(),
  sourceId?: string
): Promise<PlaylistSyncReport> => {
  const { invalid, sources } = readPlaylistSyncSources();
  const selected = sourceId
    ? sources.filter((source) => source.id === sourceId)
    : sources;
  const unknownSource =
    sourceId && selected.length === 0
      ? [`No playlist sync source is named "${sourceId}".`]
      : [];
  const invalidSources = [...invalid, ...unknownSource];

  const lockOwner = await acquireLock(kv, now);
  if (!lockOwner) {
    return blankReport(now, invalidSources, true);
  }

  try {
    const [spotify, youtube, musicUserToken, targetsRaw, quotaRaw] =
      await Promise.all([
        authoriseSpotify(kv, env),
        authoriseYoutube(kv, env),
        kv.get(APPLE_MUSIC_USER_TOKEN_KV_KEY),
        kv.get(TARGETS_KEY),
        kv.get(QUOTA_KEY),
      ]);
    const targets = parseTargets(targetsRaw);
    const quotaDay = youtubeQuotaDay(now);
    const bag: SyncBag = {
      developerToken: await createAppleMusicDeveloperToken(env),
      kv,
      lockOwner,
      memory: new Map(),
      musicUserToken:
        musicUserToken?.trim() || env.APPLE_MUSIC_USER_TOKEN?.trim() || null,
      now,
      quota: quotaForDay(parseQuota(quotaRaw), quotaDay),
      quotaDay,
      targets,
    };
    const playlists = await syncSources(bag, selected, 0, spotify, youtube, []);

    const report: PlaylistSyncReport = {
      finishedAt: Date.now(),
      invalidSources,
      lockSkipped: false,
      playlists,
      startedAt: now,
    };
    if (!sourceId || selected.length > 0) {
      await kv.put(LAST_RESULT_KEY, JSON.stringify(report));
    }
    return report;
  } catch (error) {
    console.error(
      "Playlist sync failed",
      error instanceof Error ? error.message : "unknown"
    );
    const report = blankReport(now, invalidSources, false);
    report.invalidSources = [
      ...invalidSources,
      errorMessage(error, "Playlist sync failed."),
    ];
    await kv.put(LAST_RESULT_KEY, JSON.stringify(report));
    return report;
  } finally {
    await releaseLock(kv, lockOwner);
  }
};
