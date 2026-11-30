import { createAppleMusicDeveloperToken } from "@/lib/apple-music-developer-token";
import type { AppleMusicSigningEnv } from "@/lib/apple-music-developer-token";
import { APPLE_MUSIC_USER_TOKEN_KV_KEY } from "@/lib/apple-music-kv";
import {
  fetchApplePlaylistTracks,
  listAppleLibraryPlaylists,
} from "@/lib/playlist-sync/apple-playlist";
import type { AppleLibraryPlaylist } from "@/lib/playlist-sync/apple-playlist";
import {
  excludeApplePlaylistIds,
  playlistSyncMode,
  readPlaylistSyncSources,
} from "@/lib/playlist-sync/config";
import { isYoutubeQuotaError } from "@/lib/playlist-sync/http";
import {
  CURSOR_KEY,
  LAST_RESULT_KEY,
  LIBRARY_KEY,
  LOCK_KEY,
  parseCursor,
  parseLock,
  parseQuota,
  parseTargets,
  QUOTA_KEY,
  TARGETS_KEY,
} from "@/lib/playlist-sync/kv";
import {
  buildLibrarySources,
  cursorAfterPlaylist,
  selectPlaylistBatch,
} from "@/lib/playlist-sync/library";
import {
  PLAYLIST_SYNC_BATCH_SIZE,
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

interface BatchProgress {
  advanceCursor: boolean;
  invalidSources: string[];
  nextCursor: string | null;
  sourceId?: string;
  startedAt: number;
}

const progressReport = (
  startedAt: number,
  invalidSources: string[],
  playlists: PlaylistSyncResult[]
): PlaylistSyncReport => ({
  finishedAt: Date.now(),
  invalidSources,
  lockSkipped: false,
  playlists,
  startedAt,
});

/** Keep a partial batch when the run stops before the last playlist. */
export const writeSyncProgress = async (
  kv: PlaylistSyncKv,
  report: PlaylistSyncReport,
  cursor: { nextId: string | null } | null
): Promise<void> => {
  await kv.put(LAST_RESULT_KEY, JSON.stringify(report));
  if (cursor) {
    await persistCursor(kv, cursor.nextId);
  }
};

const storeProgress = (
  sourceId: string | undefined,
  playlists: readonly PlaylistSyncResult[]
): boolean => !sourceId || playlists.length > 0;

const syncSources = async (
  bag: SyncBag,
  selected: readonly PlaylistSyncSource[],
  index: number,
  spotify: ServiceAuth,
  youtube: ServiceAuth,
  playlists: PlaylistSyncResult[],
  progress: BatchProgress
): Promise<PlaylistSyncResult[]> => {
  const source = selected[index];
  if (!source) {
    return playlists;
  }

  await renewLock(bag.kv, bag.lockOwner, Date.now());
  playlists.push(await syncSource(bag, source, spotify, youtube));
  if (storeProgress(progress.sourceId, playlists)) {
    await writeSyncProgress(
      bag.kv,
      progressReport(progress.startedAt, progress.invalidSources, playlists),
      progress.advanceCursor
        ? {
            nextId: cursorAfterPlaylist(selected, index, progress.nextCursor),
          }
        : null
    );
  }

  return syncSources(
    bag,
    selected,
    index + 1,
    spotify,
    youtube,
    playlists,
    progress
  );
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

const LIBRARY_UNAVAILABLE =
  "Apple Music library could not be listed. Renew the Music User Token.";

const unknownSource = (
  invalidSources: readonly string[],
  sources: readonly PlaylistSyncSource[],
  sourceId: string | undefined
): string[] => {
  if (!sourceId || sources.some((source) => source.id === sourceId)) {
    return [...invalidSources];
  }

  return [...invalidSources, `No playlist sync source is named "${sourceId}".`];
};

interface SyncSelection {
  advanceCursor: boolean;
  catalogue: readonly PlaylistSyncSource[];
  invalidSources: string[];
  nextCursor: string | null;
  selected: readonly PlaylistSyncSource[];
  storeLibrary: boolean;
}

const configuredSelection = (
  invalidSources: readonly string[],
  sources: readonly PlaylistSyncSource[],
  sourceId: string | undefined
): SyncSelection => {
  const selected = sourceId
    ? sources.filter((source) => source.id === sourceId)
    : sources;
  return {
    advanceCursor: false,
    catalogue: [],
    invalidSources: unknownSource(invalidSources, sources, sourceId),
    nextCursor: null,
    selected,
    storeLibrary: false,
  };
};

const readLibrary = async (
  developerToken: string | null,
  musicUserToken: string | null
): Promise<{ error: string | null; playlists: AppleLibraryPlaylist[] }> => {
  if (!developerToken || !musicUserToken) {
    return { error: LIBRARY_UNAVAILABLE, playlists: [] };
  }

  try {
    const playlists = await listAppleLibraryPlaylists(
      developerToken,
      musicUserToken
    );
    if (!playlists) {
      return { error: LIBRARY_UNAVAILABLE, playlists: [] };
    }

    return { error: null, playlists };
  } catch (error) {
    return {
      error: errorMessage(error, "Apple Music library could not be listed."),
      playlists: [],
    };
  }
};

interface ChooseInput {
  configured: readonly PlaylistSyncSource[];
  developerToken: string | null;
  invalid: readonly string[];
  kv: PlaylistSyncKv;
  musicUserToken: string | null;
  sourceId?: string;
}

const librarySelection = async (
  input: ChooseInput,
  playlists: readonly AppleLibraryPlaylist[]
): Promise<SyncSelection> => {
  const sources = await buildLibrarySources(
    playlists,
    input.configured,
    excludeApplePlaylistIds
  );
  const invalidSources = unknownSource(input.invalid, sources, input.sourceId);
  if (input.sourceId) {
    return {
      advanceCursor: false,
      catalogue: sources,
      invalidSources,
      nextCursor: null,
      selected: sources.filter((source) => source.id === input.sourceId),
      storeLibrary: true,
    };
  }

  const page = selectPlaylistBatch(
    sources,
    parseCursor(await input.kv.get(CURSOR_KEY)),
    PLAYLIST_SYNC_BATCH_SIZE
  );
  return {
    advanceCursor: true,
    catalogue: sources,
    invalidSources,
    nextCursor: page.nextCursor,
    selected: page.batch,
    storeLibrary: true,
  };
};

const chooseSyncBatch = async (input: ChooseInput): Promise<SyncSelection> => {
  if (playlistSyncMode === "configured") {
    return configuredSelection(input.invalid, input.configured, input.sourceId);
  }

  const listed = await readLibrary(input.developerToken, input.musicUserToken);
  if (listed.error) {
    return configuredSelection(
      [...input.invalid, listed.error],
      input.configured,
      input.sourceId
    );
  }

  return librarySelection(input, listed.playlists);
};

const snapshotPlaylist = (source: PlaylistSyncSource): PlaylistSyncSource => ({
  applePlaylistId: source.applePlaylistId,
  id: source.id,
  name: source.name,
  ...(source.spotifyPlaylistId
    ? { spotifyPlaylistId: source.spotifyPlaylistId }
    : {}),
  ...(source.youtubePlaylistId
    ? { youtubePlaylistId: source.youtubePlaylistId }
    : {}),
});

const persistLibrarySnapshot = (
  kv: PlaylistSyncKv,
  sources: readonly PlaylistSyncSource[]
): Promise<void> =>
  kv.put(
    LIBRARY_KEY,
    JSON.stringify({
      found: sources.length,
      playlists: sources.map(snapshotPlaylist),
    })
  );

const persistCursor = (
  kv: PlaylistSyncKv,
  nextId: string | null
): Promise<void> => kv.put(CURSOR_KEY, JSON.stringify({ nextId }));

const runLockedSync = async (
  kv: PlaylistSyncKv,
  env: PlaylistSyncEnv,
  now: number,
  sourceId: string | undefined,
  lockOwner: string,
  configured: ReturnType<typeof readPlaylistSyncSources>
): Promise<PlaylistSyncReport> => {
  let invalidSources = [...configured.invalid];
  const playlists: PlaylistSyncResult[] = [];
  try {
    const [
      spotify,
      youtube,
      musicUserToken,
      targetsRaw,
      quotaRaw,
      developerToken,
    ] = await Promise.all([
      authoriseSpotify(kv, env),
      authoriseYoutube(kv, env),
      kv.get(APPLE_MUSIC_USER_TOKEN_KV_KEY),
      kv.get(TARGETS_KEY),
      kv.get(QUOTA_KEY),
      createAppleMusicDeveloperToken(env),
    ]);
    const userToken =
      musicUserToken?.trim() || env.APPLE_MUSIC_USER_TOKEN?.trim() || null;
    const {
      advanceCursor,
      catalogue,
      invalidSources: batchInvalid,
      nextCursor,
      selected,
      storeLibrary,
    } = await chooseSyncBatch({
      configured: configured.sources,
      developerToken,
      invalid: configured.invalid,
      kv,
      musicUserToken: userToken,
      sourceId,
    });
    invalidSources = batchInvalid;
    if (storeLibrary) {
      await persistLibrarySnapshot(kv, catalogue);
    }

    const quotaDay = youtubeQuotaDay(now);
    const bag: SyncBag = {
      developerToken,
      kv,
      lockOwner,
      memory: new Map(),
      musicUserToken: userToken,
      now,
      quota: quotaForDay(parseQuota(quotaRaw), quotaDay),
      quotaDay,
      targets: parseTargets(targetsRaw),
    };
    const progress: BatchProgress = {
      advanceCursor,
      invalidSources,
      nextCursor,
      sourceId,
      startedAt: now,
    };
    await syncSources(bag, selected, 0, spotify, youtube, playlists, progress);
    const report = progressReport(now, invalidSources, playlists);
    if (storeProgress(sourceId, playlists)) {
      await writeSyncProgress(
        kv,
        report,
        advanceCursor ? { nextId: nextCursor } : null
      );
    }

    return report;
  } catch (error) {
    console.error(
      "Playlist sync failed",
      error instanceof Error ? error.message : "unknown"
    );
    const report = blankReport(now, invalidSources, false);
    report.playlists = playlists;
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

export interface PlaylistSyncStart {
  done: Promise<PlaylistSyncReport>;
  started: true;
}

export interface PlaylistSyncBusy {
  report: PlaylistSyncReport;
  started: false;
}

/** Take the lock and start the batch. The caller decides whether to await it. */
export const beginPlaylistSync = async (
  kv: PlaylistSyncKv,
  env: PlaylistSyncEnv,
  now = Date.now(),
  sourceId?: string
): Promise<PlaylistSyncBusy | PlaylistSyncStart> => {
  const configured = readPlaylistSyncSources();
  const lockOwner = await acquireLock(kv, now);
  if (!lockOwner) {
    return {
      report: blankReport(now, configured.invalid, true),
      started: false,
    };
  }

  return {
    done: runLockedSync(kv, env, now, sourceId, lockOwner, configured),
    started: true,
  };
};

export const syncPlaylists = async (
  kv: PlaylistSyncKv,
  env: PlaylistSyncEnv,
  now = Date.now(),
  sourceId?: string
): Promise<PlaylistSyncReport> => {
  const begun = await beginPlaylistSync(kv, env, now, sourceId);
  if (!begun.started) {
    return begun.report;
  }

  return begun.done;
};
