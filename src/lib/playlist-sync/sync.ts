import { createAppleMusicDeveloperToken } from "@/lib/apple-music-developer-token";
import type { AppleMusicSigningEnv } from "@/lib/apple-music-developer-token";
import { APPLE_MUSIC_USER_TOKEN_KV_KEY } from "@/lib/apple-music-kv";
import {
  fetchApplePlaylistTracks,
  listAppleLibraryPlaylists,
} from "@/lib/playlist-sync/apple-playlist";
import type { AppleLibraryPlaylist } from "@/lib/playlist-sync/apple-playlist";
import {
  isSyncBudgetError,
  isSyncLockLostError,
  pauseFor,
  syncLockLostError,
} from "@/lib/playlist-sync/budget";
import {
  excludeApplePlaylistIds,
  playlistSyncMode,
  readPlaylistSyncSources,
} from "@/lib/playlist-sync/config";
import {
  asRecord,
  isRetryableServiceError,
  isYoutubeQuotaError,
} from "@/lib/playlist-sync/http";
import {
  CURSOR_KEY,
  LAST_RESULT_KEY,
  LIBRARY_KEY,
  LOCK_KEY,
  lockIsActive,
  parseCursor,
  parseLock,
  parsePlaylistWork,
  parseQuota,
  parseTargets,
  QUOTA_KEY,
  RUN_REQUEST_KEY,
  TARGETS_KEY,
  workKey,
} from "@/lib/playlist-sync/kv";
import {
  buildLibrarySources,
  cursorAfterPlaylist,
  selectPlaylistBatch,
} from "@/lib/playlist-sync/library";
import {
  KV_SAME_KEY_WRITE_GAP_MS,
  PLAYLIST_MATCH_SAVE_EVERY,
  PLAYLIST_SYNC_BATCH_SIZE,
  SYNC_LOCK_HEARTBEAT_MS,
  SYNC_LOCK_TTL_SECONDS,
  SYNC_RUN_BUDGET_MS,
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
import { readRunRequest } from "@/lib/playlist-sync/schedule";
import {
  searchSpotifyTracks,
  spotifyFuzzyQuery,
  spotifyIsrcQuery,
} from "@/lib/playlist-sync/spotify-api";
import type { SpotifyWriteOptions } from "@/lib/playlist-sync/spotify-api";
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
  PlaylistWork,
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
  clock: () => number;
  deadlineMs: number;
  developerToken: string | null;
  kv: PlaylistSyncKv;
  lockOwner: string;
  lockRenewedAt: number;
  memory: Map<string, CachedMatch>;
  musicUserToken: string | null;
  now: number;
  pause: (ms: number) => Promise<void>;
  quota: YoutubeQuotaState;
  quotaDay: string;
  targets: PlaylistTargets;
}

export interface SyncPlaylistsOptions {
  clock?: () => number;
  deadlineMs?: number;
  pause?: (ms: number) => Promise<void>;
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

const acquireLock = async (
  kv: PlaylistSyncKv,
  now: number
): Promise<string | null> => {
  const existing = parseLock(await kv.get(LOCK_KEY));
  if (lockIsActive(existing, now)) {
    return null;
  }

  const owner = createOauthState();
  await writeLock(kv, owner, now);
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
): Promise<boolean> => {
  const existing = parseLock(await kv.get(LOCK_KEY));
  if (existing?.owner !== owner) {
    return false;
  }

  await writeLock(kv, owner, now);
  return true;
};

const writeLock = (
  kv: PlaylistSyncKv,
  owner: string,
  now: number
): Promise<void> =>
  kv.put(LOCK_KEY, JSON.stringify({ owner, startedAt: now }), {
    expirationTtl: SYNC_LOCK_TTL_SECONDS,
  });

const heartbeatLock = async (bag: SyncBag, force = false): Promise<boolean> => {
  const now = bag.clock();
  if (!force && now - bag.lockRenewedAt < SYNC_LOCK_HEARTBEAT_MS) {
    return true;
  }

  const renewed = await renewLock(bag.kv, bag.lockOwner, now);
  if (renewed) {
    bag.lockRenewedAt = bag.clock();
  }

  return renewed;
};

const continueRun = (bag: SyncBag): Promise<boolean> => {
  if (bag.clock() >= bag.deadlineMs) {
    return Promise.resolve(false);
  }

  return heartbeatLock(bag);
};

const LOCK_DELETE_ATTEMPTS = 4;
const LOCK_DELETE_MAX_DELAY_MS = 8000;

const KV_DELETE_STATUS = /KV DELETE failed: (?<status>\d{3})\b/u;
const RETRY_AFTER_VALUE = /Retry-After:\s*(?<value>\S+)/iu;

interface LockReleaseTiming {
  clock: () => number;
  pause: (ms: number) => Promise<void>;
  writtenAt: number;
}

const kvDeleteStatus = (error: unknown): number | null => {
  if (!(error instanceof Error)) {
    return null;
  }

  const status = KV_DELETE_STATUS.exec(error.message)?.groups?.status;
  return status === undefined ? null : Number(status);
};

const isRetryableKvDelete = (error: unknown): boolean => {
  const status = kvDeleteStatus(error);
  return status === 429 || (status !== null && status >= 500);
};

const retryAfterField = (error: Error): string | null => {
  const retryAfter = asRecord(error)?.retryAfter;
  if (typeof retryAfter === "number" && Number.isFinite(retryAfter)) {
    return String(retryAfter);
  }

  if (typeof retryAfter !== "string") {
    return null;
  }

  const trimmed = retryAfter.trim();
  return trimmed.length > 0 ? trimmed : null;
};

/** Binding errors omit headers. Read Retry-After from the message or a field. */
const retryAfterHeader = (error: Error): string | null =>
  retryAfterField(error) ??
  RETRY_AFTER_VALUE.exec(error.message)?.groups?.value ??
  null;

const retryAfterMs = (header: string, now: number): number | null => {
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.round(seconds * 1000);
  }

  const when = Date.parse(header);
  if (!Number.isFinite(when)) {
    return null;
  }

  return Math.max(0, when - now);
};

const lockDeleteDelayMs = (
  error: Error,
  attempt: number,
  now: number
): number => {
  const header = retryAfterHeader(error);
  const requested = header === null ? null : retryAfterMs(header, now);
  const backoff = KV_SAME_KEY_WRITE_GAP_MS * 2 ** Math.min(attempt, 3);
  const delay = requested === null ? backoff : requested;
  return Math.min(
    LOCK_DELETE_MAX_DELAY_MS,
    Math.max(KV_SAME_KEY_WRITE_GAP_MS, delay)
  );
};

const waitForLockWriteGap = async (
  timing: LockReleaseTiming
): Promise<void> => {
  const remaining =
    KV_SAME_KEY_WRITE_GAP_MS - (timing.clock() - timing.writtenAt);
  if (remaining > 0) {
    await timing.pause(remaining);
  }
};

const warnLockRelease = (error: unknown): void => {
  console.warn(
    "Playlist sync lock release failed. The lock expires on its own.",
    error instanceof Error ? error.message : "unknown"
  );
};

const deleteLockKey = async (
  kv: PlaylistSyncKv,
  timing: LockReleaseTiming,
  attempt = 0
): Promise<void> => {
  if (attempt === 0) {
    await waitForLockWriteGap(timing);
  }

  try {
    await kv.delete(LOCK_KEY);
  } catch (error) {
    const giveUp =
      !(error instanceof Error) ||
      !isRetryableKvDelete(error) ||
      attempt >= LOCK_DELETE_ATTEMPTS - 1;
    if (giveUp) {
      warnLockRelease(error);
      return;
    }

    await timing.pause(lockDeleteDelayMs(error, attempt, timing.clock()));
    await deleteLockKey(kv, timing, attempt + 1);
  }
};

const releaseLock = async (
  kv: PlaylistSyncKv,
  owner: string,
  timing: LockReleaseTiming
): Promise<void> => {
  const existing = parseLock(await kv.get(LOCK_KEY));
  if (existing?.owner !== owner) {
    return;
  }

  await deleteLockKey(kv, timing);
};

const persistQuota = (bag: SyncBag): Promise<void> =>
  bag.kv.put(QUOTA_KEY, JSON.stringify(bag.quota));

const searchSpotify = (
  token: string,
  track: SourceTrack,
  mode: "fuzzy" | "isrc",
  options: SpotifyWriteOptions
): Promise<MatchSearchResult> => {
  if (mode === "isrc" && track.isrc) {
    return searchSpotifyTracks(token, spotifyIsrcQuery(track.isrc), options);
  }

  return searchSpotifyTracks(
    token,
    spotifyFuzzyQuery(track.title, track.artist),
    options
  );
};

const spotifyCallOptions = (bag: SyncBag): SpotifyWriteOptions => ({
  clock: bag.clock,
  deadlineMs: bag.deadlineMs,
  pause: bag.pause,
});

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
    (mode) => searchSpotify(token, track, mode, spotifyCallOptions(bag))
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

const emptyWork = (source: PlaylistSyncSource, now: number): PlaylistWork => ({
  appleComplete: false,
  appleNext: null,
  applePlaylistId: source.applePlaylistId,
  appleTruncated: false,
  catalogPending: false,
  matchedThrough: 0,
  sourceId: source.id,
  spotifyDone: false,
  spotifyIds: [],
  spotifyUnmatched: [],
  spotifyUnmatchedCount: 0,
  spotifyWritten: 0,
  tracks: [],
  updatedAt: now,
  youtubeDone: false,
  youtubeIds: [],
  youtubeUnmatched: [],
  youtubeUnmatchedCount: 0,
});

const saveWork = async (bag: SyncBag, work: PlaylistWork): Promise<void> => {
  const stored: PlaylistWork = { ...work, updatedAt: bag.clock() };
  await bag.kv.put(workKey(work.sourceId), JSON.stringify(stored));
};

const loadWork = async (
  bag: SyncBag,
  source: PlaylistSyncSource
): Promise<PlaylistWork> => {
  const parsed = parsePlaylistWork(await bag.kv.get(workKey(source.id)));
  if (
    !parsed ||
    parsed.sourceId !== source.id ||
    parsed.applePlaylistId !== source.applePlaylistId
  ) {
    return emptyWork(source, bag.clock());
  }

  return parsed;
};

const partialService = (
  auth: ServiceAuth,
  unmatched: readonly UnmatchedTrack[],
  unmatchedCount: number,
  partial: boolean
): ServiceSyncResult => ({
  ...authResult(auth),
  partial,
  unmatched: unmatched.slice(0, UNMATCHED_REPORT_LIMIT),
  unmatchedCount,
});

const resultFor = (
  source: PlaylistSyncSource,
  work: PlaylistWork,
  spotify: ServiceSyncResult,
  youtube: ServiceSyncResult,
  deferred: boolean,
  appleError: string | null = null
): PlaylistSyncResult => ({
  appleCount: work.tracks.length,
  appleError,
  appleTruncated: work.appleTruncated,
  deferred,
  id: source.id,
  name: source.name,
  spotify,
  youtube,
});

const countUnmatched = (
  before: number,
  list: UnmatchedTrack[],
  count: number
): number => {
  if (list.length === before) {
    return count;
  }

  if (list.length > UNMATCHED_REPORT_LIMIT) {
    list.pop();
  }

  return count + 1;
};

interface AppleStep {
  error: string | null;
  resume: boolean;
}

const APPLE_SIGNING = "Apple Music signing secrets are not configured.";
const APPLE_TOKEN =
  "Apple Music could not be read. Renew the Music User Token.";

const readAppleWork = async (
  bag: SyncBag,
  source: PlaylistSyncSource,
  work: PlaylistWork
): Promise<AppleStep> => {
  if (!bag.developerToken) {
    return { error: APPLE_SIGNING, resume: false };
  }

  try {
    const read = await fetchApplePlaylistTracks(
      bag.developerToken,
      bag.musicUserToken,
      source.applePlaylistId,
      {
        catalogPending: work.appleComplete && work.catalogPending,
        continueRun: () => continueRun(bag),
        resumeUrl: work.appleComplete ? null : work.appleNext,
        tracks: work.tracks,
      }
    );
    if (!read) {
      return { error: APPLE_TOKEN, resume: false };
    }

    work.tracks = [...read.tracks];
    work.appleTruncated ||= read.truncated;
    work.appleNext = read.complete ? null : read.next;
    work.appleComplete = read.complete;
    work.catalogPending = read.catalogPending;
    await saveWork(bag, work);
    return { error: null, resume: false };
  } catch (error) {
    if (isSyncBudgetError(error) || isSyncLockLostError(error)) {
      throw error;
    }

    return {
      error: errorMessage(error, "Apple Music could not be read."),
      resume: work.tracks.length > 0 || isRetryableServiceError(error),
    };
  }
};

const saveMatchProgress = async (
  bag: SyncBag,
  work: PlaylistWork
): Promise<void> => {
  await saveWork(bag, work);
  await persistQuota(bag);
};

const matchNextTrack = async (
  bag: SyncBag,
  work: PlaylistWork,
  spotify: ServiceAuth,
  youtube: ServiceAuth,
  lists: MatchLists
): Promise<void> => {
  if (work.matchedThrough >= work.tracks.length) {
    await saveMatchProgress(bag, work);
    return;
  }

  if (!(await continueRun(bag))) {
    await saveMatchProgress(bag, work);
    return;
  }

  const track = work.tracks[work.matchedThrough];
  if (!track) {
    return;
  }

  const spotifyBefore = lists.spotifyUnmatched.length;
  const youtubeBefore = lists.youtubeUnmatched.length;
  try {
    await matchSpotifyTrack(bag, track, spotify, lists);
  } catch (error) {
    if (isSyncBudgetError(error) || isSyncLockLostError(error)) {
      throw error;
    }

    lists.spotifyUnmatched.push(
      unmatchedFrom(track, errorMessage(error, NO_SPOTIFY))
    );
  }

  if (!work.youtubeDone) {
    try {
      await matchYoutubeTrack(bag, track, youtube, lists);
    } catch (error) {
      if (isSyncBudgetError(error) || isSyncLockLostError(error)) {
        throw error;
      }

      lists.youtubeUnmatched.push(
        unmatchedFrom(track, errorMessage(error, NO_YOUTUBE))
      );
    }
  }
  work.spotifyUnmatchedCount = countUnmatched(
    spotifyBefore,
    lists.spotifyUnmatched,
    work.spotifyUnmatchedCount
  );
  work.youtubeUnmatchedCount = countUnmatched(
    youtubeBefore,
    lists.youtubeUnmatched,
    work.youtubeUnmatchedCount
  );
  work.matchedThrough += 1;
  if (work.matchedThrough % PLAYLIST_MATCH_SAVE_EVERY === 0) {
    await saveMatchProgress(bag, work);
  }

  await matchNextTrack(bag, work, spotify, youtube, lists);
};

const matchWork = (
  bag: SyncBag,
  work: PlaylistWork,
  spotify: ServiceAuth,
  youtube: ServiceAuth
): Promise<void> =>
  matchNextTrack(bag, work, spotify, youtube, {
    spotifyIds: work.spotifyIds,
    spotifyUnmatched: work.spotifyUnmatched,
    youtubeIds: work.youtubeIds,
    youtubeUnmatched: work.youtubeUnmatched,
  });

const writeSpotifyWork = async (
  bag: SyncBag,
  source: PlaylistSyncSource,
  work: PlaylistWork,
  spotify: ServiceAuth
): Promise<ServiceSyncResult> => {
  if (!spotify.token) {
    work.spotifyDone = true;
    return partialService(
      spotify,
      work.spotifyUnmatched,
      work.spotifyUnmatchedCount,
      false
    );
  }

  if (!(await continueRun(bag))) {
    return partialService(
      spotify,
      work.spotifyUnmatched,
      work.spotifyUnmatchedCount,
      true
    );
  }

  try {
    const mirrored = await mirrorSpotify(
      bag.kv,
      bag.targets,
      source,
      spotify.token,
      work.spotifyIds,
      work.spotifyUnmatched,
      {
        clock: bag.clock,
        deadlineMs: bag.deadlineMs,
        onProgress: async (written) => {
          work.spotifyWritten = written;
          await saveWork(bag, work);
          if (!(await heartbeatLock(bag, true))) {
            throw syncLockLostError();
          }
        },
        pause: bag.pause,
        written: work.spotifyWritten,
      }
    );
    work.spotifyDone = true;
    await saveWork(bag, work);
    return {
      ...mirrored,
      unmatched: work.spotifyUnmatched.slice(0, UNMATCHED_REPORT_LIMIT),
      unmatchedCount: work.spotifyUnmatchedCount,
    };
  } catch (error) {
    if (isSyncBudgetError(error) || isSyncLockLostError(error)) {
      throw error;
    }

    const failed = failedService(spotify, error, work.spotifyUnmatched);
    failed.unmatchedCount = work.spotifyUnmatchedCount;
    return failed;
  }
};

const writeYoutubeWork = async (
  bag: SyncBag,
  source: PlaylistSyncSource,
  work: PlaylistWork,
  youtube: ServiceAuth
): Promise<ServiceSyncResult> => {
  if (!youtube.token) {
    work.youtubeDone = true;
    return partialService(
      youtube,
      work.youtubeUnmatched,
      work.youtubeUnmatchedCount,
      false
    );
  }

  if (!(await continueRun(bag))) {
    return partialService(
      youtube,
      work.youtubeUnmatched,
      work.youtubeUnmatchedCount,
      true
    );
  }

  if (!(await heartbeatLock(bag, true))) {
    throw syncLockLostError();
  }

  try {
    const mirrored = await mirrorYoutube(
      bag.kv,
      bag.targets,
      source,
      youtube.token,
      work.youtubeIds,
      work.youtubeUnmatched,
      bag.quota,
      bag.quotaDay
    );
    bag.quota = mirrored.quota;
    work.youtubeDone = true;
    await persistQuota(bag);
    await saveWork(bag, work);
    return {
      ...mirrored.result,
      unmatched: work.youtubeUnmatched.slice(0, UNMATCHED_REPORT_LIMIT),
      unmatchedCount: work.youtubeUnmatchedCount,
    };
  } catch (error) {
    if (isSyncBudgetError(error) || isSyncLockLostError(error)) {
      throw error;
    }

    work.youtubeDone = true;
    await saveWork(bag, work);
    const failed = failedService(youtube, error, work.youtubeUnmatched);
    failed.unmatchedCount = work.youtubeUnmatchedCount;
    return failed;
  }
};

interface PlaylistOutcome {
  finished: boolean;
  result: PlaylistSyncResult;
}

/** A service error left no Spotify ids. Search again next run instead of skipping. */
const spotifyMatchShouldRetry = (work: PlaylistWork): boolean =>
  !work.spotifyDone &&
  work.tracks.length > 0 &&
  work.spotifyIds.length === 0 &&
  work.spotifyUnmatched.some((item) => item.reason !== NO_SPOTIFY);

const syncSource = async (
  bag: SyncBag,
  source: PlaylistSyncSource,
  spotify: ServiceAuth,
  youtube: ServiceAuth
): Promise<PlaylistOutcome> => {
  const work = await loadWork(bag, source);
  const spotifyView = (): ServiceSyncResult =>
    partialService(
      spotify,
      work.spotifyUnmatched,
      work.spotifyUnmatchedCount,
      !work.spotifyDone
    );
  const youtubeView = (): ServiceSyncResult =>
    partialService(
      youtube,
      work.youtubeUnmatched,
      work.youtubeUnmatchedCount,
      !work.youtubeDone
    );
  const deferred = (
    spotifyResult: ServiceSyncResult,
    youtubeResult: ServiceSyncResult,
    appleError: string | null = null
  ): PlaylistOutcome => ({
    finished: false,
    result: resultFor(
      source,
      work,
      spotifyResult,
      youtubeResult,
      true,
      appleError
    ),
  });

  try {
    if (!work.appleComplete || work.catalogPending) {
      const apple = await readAppleWork(bag, source, work);
      if (apple.error) {
        if (!apple.resume) {
          await bag.kv.delete(workKey(source.id));
        }

        const outcome = resultFor(
          source,
          work,
          authResult(spotify),
          authResult(youtube),
          apple.resume,
          apple.error
        );
        return { finished: !apple.resume, result: outcome };
      }

      if (!work.appleComplete || work.catalogPending) {
        return deferred(spotifyView(), youtubeView());
      }
    }

    if (work.matchedThrough < work.tracks.length) {
      await matchWork(bag, work, spotify, youtube);
      if (work.matchedThrough < work.tracks.length) {
        return deferred(spotifyView(), youtubeView());
      }
    }

    let spotifyResult = spotifyView();
    if (!work.spotifyDone) {
      spotifyResult = await writeSpotifyWork(bag, source, work, spotify);
    }

    let youtubeResult = youtubeView();
    if (!work.youtubeDone) {
      youtubeResult = await writeYoutubeWork(bag, source, work, youtube);
    }

    if (spotifyMatchShouldRetry(work)) {
      work.matchedThrough = 0;
      work.spotifyIds = [];
      work.spotifyUnmatched = [];
      work.spotifyUnmatchedCount = 0;
      // A later pass appends YouTube ids, so an unfinished pass must start empty.
      if (!work.youtubeDone) {
        work.youtubeIds = [];
        work.youtubeUnmatched = [];
        work.youtubeUnmatchedCount = 0;
      }

      await saveWork(bag, work);
    }

    if (!work.spotifyDone || !work.youtubeDone) {
      return deferred(spotifyResult, youtubeResult);
    }

    await bag.kv.delete(workKey(source.id));
    return {
      finished: true,
      result: resultFor(source, work, spotifyResult, youtubeResult, false),
    };
  } catch (error) {
    if (isSyncBudgetError(error) || isSyncLockLostError(error)) {
      await saveWork(bag, work);
      const spotifyResult = spotifyView();
      if (isSyncLockLostError(error)) {
        spotifyResult.error = error.message;
      }

      return deferred(spotifyResult, youtubeView());
    }

    const failedSpotify = failedService(spotify, error, work.spotifyUnmatched);
    const failedYoutube = failedService(youtube, error, work.youtubeUnmatched);
    await bag.kv.delete(workKey(source.id));
    return {
      finished: true,
      result: resultFor(source, work, failedSpotify, failedYoutube, false),
    };
  }
};

interface BatchProgress {
  advanceCursor: boolean;
  invalidSources: string[];
  nextCursor: string | null;
  sourceId?: string;
  startedAt: number;
  stoppedEarly: boolean;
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

  if (bag.clock() >= bag.deadlineMs) {
    progress.stoppedEarly = true;
    if (progress.advanceCursor && storeProgress(progress.sourceId, playlists)) {
      await writeSyncProgress(
        bag.kv,
        progressReport(progress.startedAt, progress.invalidSources, playlists),
        { nextId: source.id }
      );
    }

    return playlists;
  }

  if (!(await heartbeatLock(bag, true))) {
    progress.stoppedEarly = true;
    return playlists;
  }

  const outcome = await syncSource(bag, source, spotify, youtube);
  playlists.push(outcome.result);
  if (storeProgress(progress.sourceId, playlists)) {
    await writeSyncProgress(
      bag.kv,
      progressReport(progress.startedAt, progress.invalidSources, playlists),
      progress.advanceCursor
        ? {
            nextId: outcome.finished
              ? cursorAfterPlaylist(selected, index, progress.nextCursor)
              : source.id,
          }
        : null
    );
  }

  if (!outcome.finished) {
    progress.stoppedEarly = true;
    return playlists;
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
  configured: ReturnType<typeof readPlaylistSyncSources>,
  options?: SyncPlaylistsOptions
): Promise<PlaylistSyncReport> => {
  const clock = options?.clock ?? ((): number => Date.now());
  const pause = options?.pause ?? pauseFor;
  const lockAcquiredAt = clock();
  let bag: SyncBag | null = null;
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
    bag = {
      clock,
      deadlineMs:
        options?.deadlineMs ?? Math.max(now, clock()) + SYNC_RUN_BUDGET_MS,
      developerToken,
      kv,
      lockOwner,
      lockRenewedAt: lockAcquiredAt,
      memory: new Map(),
      musicUserToken: userToken,
      now,
      pause,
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
      stoppedEarly: false,
    };
    await syncSources(bag, selected, 0, spotify, youtube, playlists, progress);
    const report = progressReport(now, invalidSources, playlists);
    if (storeProgress(sourceId, playlists)) {
      await writeSyncProgress(
        kv,
        report,
        advanceCursor && !progress.stoppedEarly ? { nextId: nextCursor } : null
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
    try {
      await releaseLock(kv, lockOwner, {
        clock,
        pause,
        writtenAt: bag?.lockRenewedAt ?? lockAcquiredAt,
      });
    } catch (error) {
      warnLockRelease(error);
    }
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
  sourceId?: string,
  options?: SyncPlaylistsOptions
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
    done: runLockedSync(kv, env, now, sourceId, lockOwner, configured, options),
    started: true,
  };
};

export const syncPlaylists = async (
  kv: PlaylistSyncKv,
  env: PlaylistSyncEnv,
  now = Date.now(),
  sourceId?: string,
  options?: SyncPlaylistsOptions
): Promise<PlaylistSyncReport> => {
  const queued = sourceId ? null : await readRunRequest(kv);
  const begun = await beginPlaylistSync(
    kv,
    env,
    now,
    sourceId ?? queued?.sourceId ?? undefined,
    options
  );
  if (!begun.started) {
    return begun.report;
  }

  const report = await begun.done;
  const keepQueued =
    Boolean(queued?.sourceId) &&
    report.playlists.some((playlist) => playlist.deferred);
  if (!keepQueued) {
    await kv.delete(RUN_REQUEST_KEY);
  }

  return report;
};
