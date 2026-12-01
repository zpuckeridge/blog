import { isYoutubeQuotaError } from "@/lib/playlist-sync/http";
import { TARGETS_KEY } from "@/lib/playlist-sync/kv";
import {
  UNMATCHED_REPORT_LIMIT,
  YOUTUBE_WRITE_DAILY_LIMIT,
} from "@/lib/playlist-sync/limits";
import { multisetDelta, sameTrackOrder } from "@/lib/playlist-sync/match";
import {
  APPLE_MUSIC_FAVOURITES_TITLE,
  mirrorTitleNeedsRename,
} from "@/lib/playlist-sync/mirror-name";
import { quotaForDay, takeYoutubeWrites } from "@/lib/playlist-sync/quota";
import {
  createSpotifyPlaylist,
  readSpotifyPlaylistName,
  readSpotifyTrackIds,
  renameSpotifyPlaylist,
  writeSpotifyTrackIds,
} from "@/lib/playlist-sync/spotify-api";
import type { SpotifyWriteOptions } from "@/lib/playlist-sync/spotify-api";
import type {
  PlaylistSyncKv,
  PlaylistSyncSource,
  PlaylistTargets,
  ServiceSyncResult,
  UnmatchedTrack,
  YoutubeQuotaState,
} from "@/lib/playlist-sync/types";
import {
  applyYoutubeOperations,
  createYoutubePlaylist,
  readYoutubeItems,
  readYoutubePlaylistTitle,
  renameYoutubePlaylist,
} from "@/lib/playlist-sync/youtube-api";
import { planYoutubeOperations } from "@/lib/playlist-sync/youtube-plan";

export const emptyServiceResult = (
  auth: ServiceSyncResult["auth"]
): ServiceSyncResult => ({
  added: 0,
  auth,
  error: null,
  partial: false,
  playlistId: null,
  removed: 0,
  skippedWipe: false,
  unmatched: [],
  unmatchedCount: 0,
  wrote: false,
});

const withUnmatched = (
  result: ServiceSyncResult,
  unmatched: readonly UnmatchedTrack[]
): ServiceSyncResult => ({
  ...result,
  unmatched: unmatched.slice(0, UNMATCHED_REPORT_LIMIT),
  unmatchedCount: unmatched.length,
});

const rememberTarget = async (
  kv: PlaylistSyncKv,
  targets: PlaylistTargets,
  sourceId: string,
  service: "spotifyPlaylistId" | "youtubePlaylistId",
  playlistId: string
): Promise<void> => {
  const current = targets[sourceId] ?? {};
  targets[sourceId] = { ...current, [service]: playlistId };
  await kv.put(TARGETS_KEY, JSON.stringify(targets));
};

export interface SpotifyMirrorHooks extends SpotifyWriteOptions {
  /** Ids already stored on Spotify for this attempt. Append from here. */
  written?: number;
}

interface TitleAlignment {
  partial: boolean;
  renamed: boolean;
}

const unchangedTitle = (): TitleAlignment => ({
  partial: false,
  renamed: false,
});

const finishMirror = (
  result: ServiceSyncResult,
  title: TitleAlignment,
  unmatched: readonly UnmatchedTrack[]
): ServiceSyncResult =>
  withUnmatched(
    {
      ...result,
      partial: result.partial || title.partial,
      wrote: result.wrote || title.renamed,
    },
    unmatched
  );

const alignSpotifyTitle = async (
  accessToken: string,
  playlistId: string,
  name: string,
  hooks?: SpotifyMirrorHooks
): Promise<TitleAlignment> => {
  if (name !== APPLE_MUSIC_FAVOURITES_TITLE) {
    return unchangedTitle();
  }

  const current = await readSpotifyPlaylistName(accessToken, playlistId, hooks);
  if (!mirrorTitleNeedsRename(name, current)) {
    return unchangedTitle();
  }

  await renameSpotifyPlaylist(accessToken, playlistId, name, hooks);
  return { partial: false, renamed: true };
};

const quotaBlocked = (
  quota: YoutubeQuotaState,
  day: string
): TitleAlignment & { quota: YoutubeQuotaState } => ({
  partial: true,
  quota: { ...quotaForDay(quota, day), writeUnits: YOUTUBE_WRITE_DAILY_LIMIT },
  renamed: false,
});

const alignYoutubeTitle = async (
  accessToken: string,
  playlistId: string,
  name: string,
  quota: YoutubeQuotaState,
  day: string
): Promise<TitleAlignment & { quota: YoutubeQuotaState }> => {
  if (name !== APPLE_MUSIC_FAVOURITES_TITLE) {
    return { ...unchangedTitle(), quota };
  }

  let current: string | null;
  try {
    current = await readYoutubePlaylistTitle(accessToken, playlistId);
  } catch (error) {
    if (!isYoutubeQuotaError(error)) {
      throw error;
    }

    return quotaBlocked(quota, day);
  }

  if (!mirrorTitleNeedsRename(name, current)) {
    return { ...unchangedTitle(), quota };
  }

  const next = takeYoutubeWrites(quota, day);
  if (!next.allowed) {
    return { partial: true, quota: next.quota, renamed: false };
  }

  try {
    await renameYoutubePlaylist(accessToken, playlistId, name);
  } catch (error) {
    if (!isYoutubeQuotaError(error)) {
      throw error;
    }

    return quotaBlocked(quota, day);
  }

  return { partial: false, quota: next.quota, renamed: true };
};

const playlistIdFor = (
  source: PlaylistSyncSource,
  targets: PlaylistTargets
): string =>
  source.spotifyPlaylistId?.trim() ||
  targets[source.id]?.spotifyPlaylistId ||
  "";

export const mirrorSpotify = async (
  kv: PlaylistSyncKv,
  targets: PlaylistTargets,
  source: PlaylistSyncSource,
  accessToken: string,
  desiredIds: readonly string[],
  unmatched: readonly UnmatchedTrack[],
  hooks?: SpotifyMirrorHooks
): Promise<ServiceSyncResult> => {
  const base = emptyServiceResult("ok");
  let playlistId = playlistIdFor(source, targets);
  const resumed = (hooks?.written ?? 0) > 0 && playlistId.length > 0;
  let title = unchangedTitle();

  if (!playlistId && desiredIds.length === 0) {
    return finishMirror(
      { ...base, skippedWipe: unmatched.length > 0 },
      title,
      unmatched
    );
  }

  if (playlistId) {
    title = await alignSpotifyTitle(
      accessToken,
      playlistId,
      source.name,
      hooks
    );
  } else {
    playlistId = await createSpotifyPlaylist(accessToken, source.name, hooks);
    await rememberTarget(
      kv,
      targets,
      source.id,
      "spotifyPlaylistId",
      playlistId
    );
  }

  if (resumed) {
    const start = Math.min(desiredIds.length, hooks?.written ?? 0);
    if (start >= desiredIds.length) {
      return finishMirror(
        { ...base, playlistId, wrote: start > 0 },
        title,
        unmatched
      );
    }

    await writeSpotifyTrackIds(accessToken, playlistId, desiredIds, undefined, {
      ...hooks,
      startIndex: start,
    });
    return finishMirror(
      {
        ...base,
        added: desiredIds.length - start,
        playlistId,
        wrote: true,
      },
      title,
      unmatched
    );
  }

  const current = await readSpotifyTrackIds(accessToken, playlistId, hooks);
  const delta = multisetDelta(current, desiredIds);
  if (sameTrackOrder(current, desiredIds)) {
    return finishMirror({ ...base, playlistId }, title, unmatched);
  }

  if (desiredIds.length === 0) {
    return finishMirror(
      { ...base, playlistId, skippedWipe: true },
      title,
      unmatched
    );
  }

  await writeSpotifyTrackIds(accessToken, playlistId, desiredIds, current, {
    ...hooks,
    startIndex: 0,
  });
  return finishMirror(
    {
      ...base,
      added: delta.added,
      playlistId,
      removed: delta.removed,
      wrote: true,
    },
    title,
    unmatched
  );
};

export const mirrorYoutube = async (
  kv: PlaylistSyncKv,
  targets: PlaylistTargets,
  source: PlaylistSyncSource,
  accessToken: string,
  desiredIds: readonly string[],
  unmatched: readonly UnmatchedTrack[],
  quota: YoutubeQuotaState,
  day: string
): Promise<{ quota: YoutubeQuotaState; result: ServiceSyncResult }> => {
  const base = emptyServiceResult("ok");
  let playlistId =
    source.youtubePlaylistId?.trim() ||
    targets[source.id]?.youtubePlaylistId ||
    "";
  let title = unchangedTitle();
  let quotaState = quota;

  if (!playlistId && desiredIds.length === 0) {
    return {
      quota: quotaState,
      result: finishMirror(
        { ...base, skippedWipe: unmatched.length > 0 },
        title,
        unmatched
      ),
    };
  }

  if (playlistId) {
    const aligned = await alignYoutubeTitle(
      accessToken,
      playlistId,
      source.name,
      quotaState,
      day
    );
    title = aligned;
    quotaState = aligned.quota;
  } else {
    playlistId = await createYoutubePlaylist(accessToken, source.name);
    await rememberTarget(
      kv,
      targets,
      source.id,
      "youtubePlaylistId",
      playlistId
    );
  }

  const current = await readYoutubeItems(accessToken, playlistId);
  const currentIds = current.map((item) => item.videoId);
  const delta = multisetDelta(currentIds, desiredIds);
  if (sameTrackOrder(currentIds, desiredIds)) {
    return {
      quota: quotaState,
      result: finishMirror({ ...base, playlistId }, title, unmatched),
    };
  }

  if (desiredIds.length === 0) {
    return {
      quota: quotaState,
      result: finishMirror(
        { ...base, playlistId, skippedWipe: true },
        title,
        unmatched
      ),
    };
  }

  const operations = planYoutubeOperations(current, desiredIds);
  const applied = await applyYoutubeOperations(
    accessToken,
    playlistId,
    operations,
    quotaState,
    day
  );
  return {
    quota: applied.quota,
    result: finishMirror(
      {
        ...base,
        added: delta.added,
        partial: applied.partial,
        playlistId,
        removed: delta.removed,
        wrote: applied.applied > 0,
      },
      title,
      unmatched
    ),
  };
};
