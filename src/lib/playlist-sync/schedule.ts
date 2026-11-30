import {
  LOCK_KEY,
  lockIsActive,
  parseLock,
  parseRunRequest,
  RUN_REQUEST_KEY,
} from "@/lib/playlist-sync/kv";
import type { RunRequest } from "@/lib/playlist-sync/kv";
import type { PlaylistSyncKv } from "@/lib/playlist-sync/types";

const SIX_HOURS_MS = 6 * 60 * 60 * 1000;

/**
 * Next six-hour cron fire, in UTC. A request that lands on a boundary waits
 * for the following one. The cron that is due at that instant has already
 * been handed to the scheduled handler.
 */
export const nextPlaylistSyncRun = (now: number): string => {
  const date = new Date(now);
  const dayStart = Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate()
  );
  const slot = Math.floor((now - dayStart) / SIX_HOURS_MS) + 1;
  return new Date(dayStart + slot * SIX_HOURS_MS).toISOString();
};

export const readRunRequest = async (
  kv: PlaylistSyncKv
): Promise<RunRequest | null> => parseRunRequest(await kv.get(RUN_REQUEST_KEY));

export interface QueuePlaylistSyncResult {
  nextScheduledRun: string;
  queued: boolean;
}

/**
 * Record that a manual run should happen on the next cron. Does not take the
 * lock and does not sync. A live lock answers `queued: false` so the route
 * can return 409.
 */
export const queuePlaylistSync = async (
  kv: PlaylistSyncKv,
  now: number,
  sourceId?: string
): Promise<QueuePlaylistSyncResult> => {
  const nextScheduledRun = nextPlaylistSyncRun(now);
  if (lockIsActive(parseLock(await kv.get(LOCK_KEY)), now)) {
    return { nextScheduledRun, queued: false };
  }

  const request: RunRequest = {
    requestedAt: now,
    sourceId: sourceId ?? null,
  };
  await kv.put(RUN_REQUEST_KEY, JSON.stringify(request));
  return { nextScheduledRun, queued: true };
};
