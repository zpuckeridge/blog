import { TARGETS_KEY } from "@/lib/playlist-sync/kv";
import { UNMATCHED_REPORT_LIMIT } from "@/lib/playlist-sync/limits";
import { multisetDelta, sameTrackOrder } from "@/lib/playlist-sync/match";
import {
  createSpotifyPlaylist,
  readSpotifyTrackIds,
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

  if (!playlistId && desiredIds.length === 0) {
    return withUnmatched(
      { ...base, skippedWipe: unmatched.length > 0 },
      unmatched
    );
  }

  if (!playlistId) {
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
      return withUnmatched(
        { ...base, playlistId, wrote: start > 0 },
        unmatched
      );
    }

    await writeSpotifyTrackIds(accessToken, playlistId, desiredIds, undefined, {
      ...hooks,
      startIndex: start,
    });
    return withUnmatched(
      {
        ...base,
        added: desiredIds.length - start,
        playlistId,
        wrote: true,
      },
      unmatched
    );
  }

  const current = await readSpotifyTrackIds(accessToken, playlistId);
  const delta = multisetDelta(current, desiredIds);
  if (sameTrackOrder(current, desiredIds)) {
    return withUnmatched({ ...base, playlistId }, unmatched);
  }

  if (desiredIds.length === 0) {
    return withUnmatched({ ...base, playlistId, skippedWipe: true }, unmatched);
  }

  await writeSpotifyTrackIds(accessToken, playlistId, desiredIds, current, {
    ...hooks,
    startIndex: 0,
  });
  return withUnmatched(
    {
      ...base,
      added: delta.added,
      playlistId,
      removed: delta.removed,
      wrote: true,
    },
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

  if (!playlistId && desiredIds.length === 0) {
    return {
      quota,
      result: withUnmatched(
        { ...base, skippedWipe: unmatched.length > 0 },
        unmatched
      ),
    };
  }

  if (!playlistId) {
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
      quota,
      result: withUnmatched({ ...base, playlistId }, unmatched),
    };
  }

  if (desiredIds.length === 0) {
    return {
      quota,
      result: withUnmatched(
        { ...base, playlistId, skippedWipe: true },
        unmatched
      ),
    };
  }

  const operations = planYoutubeOperations(current, desiredIds);
  const applied = await applyYoutubeOperations(
    accessToken,
    playlistId,
    operations,
    quota,
    day
  );
  return {
    quota: applied.quota,
    result: withUnmatched(
      {
        ...base,
        added: delta.added,
        partial: applied.partial,
        playlistId,
        removed: delta.removed,
        wrote: applied.applied > 0,
      },
      unmatched
    ),
  };
};
