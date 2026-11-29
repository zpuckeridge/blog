import { APPLE_MUSIC_USER_TOKEN_KV_KEY } from "@/lib/apple-music-kv";
import { readPlaylistSyncSources } from "@/lib/playlist-sync/config";
import {
  LAST_RESULT_KEY,
  LOCK_KEY,
  parseLock,
  parseQuota,
  parseSyncReport,
  parseTargets,
  QUOTA_KEY,
  SPOTIFY_REFRESH_KEY,
  TARGETS_KEY,
  YOUTUBE_REFRESH_KEY,
} from "@/lib/playlist-sync/kv";
import {
  PLAYLIST_SYNC_CRON,
  SYNC_LOCK_TTL_MS,
  YOUTUBE_SEARCH_DAILY_LIMIT,
  YOUTUBE_WRITE_DAILY_LIMIT,
} from "@/lib/playlist-sync/limits";
import { quotaForDay, youtubeQuotaDay } from "@/lib/playlist-sync/quota";
import type { PlaylistSyncEnv } from "@/lib/playlist-sync/sync";
import type { PlaylistSyncKv } from "@/lib/playlist-sync/types";
import { getSiteUrl } from "@/lib/site";

export const SPOTIFY_CALLBACK_PATH = "/api/playlist-sync/spotify/callback";
export const YOUTUBE_CALLBACK_PATH = "/api/playlist-sync/youtube/callback";

const present = (value: string | undefined): boolean => Boolean(value?.trim());

export const missingPlaylistSyncSecrets = (env: PlaylistSyncEnv): string[] => {
  const missing: string[] = [];
  if (!present(env.SPOTIFY_CLIENT_ID)) {
    missing.push("SPOTIFY_CLIENT_ID");
  }
  if (!present(env.SPOTIFY_CLIENT_SECRET)) {
    missing.push("SPOTIFY_CLIENT_SECRET");
  }
  if (!present(env.GOOGLE_CLIENT_ID)) {
    missing.push("GOOGLE_CLIENT_ID");
  }
  if (!present(env.GOOGLE_CLIENT_SECRET)) {
    missing.push("GOOGLE_CLIENT_SECRET");
  }
  if (!present(env.APPLE_MUSIC_TEAM_ID)) {
    missing.push("APPLE_MUSIC_TEAM_ID");
  }
  if (!present(env.APPLE_MUSIC_KEY_ID)) {
    missing.push("APPLE_MUSIC_KEY_ID");
  }
  if (!present(env.APPLE_MUSIC_PRIVATE_KEY)) {
    missing.push("APPLE_MUSIC_PRIVATE_KEY");
  }

  return missing;
};

export const buildPlaylistSyncStatus = async (
  kv: PlaylistSyncKv,
  env: PlaylistSyncEnv,
  now = Date.now()
): Promise<Record<string, unknown>> => {
  const [
    spotifyRefresh,
    youtubeRefresh,
    musicUserToken,
    targetsRaw,
    quotaRaw,
    lastRaw,
    lockRaw,
  ] = await Promise.all([
    kv.get(SPOTIFY_REFRESH_KEY),
    kv.get(YOUTUBE_REFRESH_KEY),
    kv.get(APPLE_MUSIC_USER_TOKEN_KV_KEY),
    kv.get(TARGETS_KEY),
    kv.get(QUOTA_KEY),
    kv.get(LAST_RESULT_KEY),
    kv.get(LOCK_KEY),
  ]);
  const { invalid, sources } = readPlaylistSyncSources();
  const targets = parseTargets(targetsRaw);
  const day = youtubeQuotaDay(now);
  const quota = quotaForDay(parseQuota(quotaRaw), day);
  const lock = parseLock(lockRaw);
  const site = getSiteUrl();

  return {
    appleMusic: {
      signingConfigured:
        present(env.APPLE_MUSIC_TEAM_ID) &&
        present(env.APPLE_MUSIC_KEY_ID) &&
        present(env.APPLE_MUSIC_PRIVATE_KEY),
      userTokenStored: Boolean(
        musicUserToken?.trim() || env.APPLE_MUSIC_USER_TOKEN?.trim()
      ),
    },
    cron: PLAYLIST_SYNC_CRON,
    google: {
      authorised: Boolean(youtubeRefresh?.trim()),
      configured:
        present(env.GOOGLE_CLIENT_ID) && present(env.GOOGLE_CLIENT_SECRET),
    },
    invalidSources: invalid,
    lastResult: parseSyncReport(lastRaw),
    missingSecrets: missingPlaylistSyncSecrets(env),
    redirectUris: {
      spotify: `${site}${SPOTIFY_CALLBACK_PATH}`,
      youtube: `${site}${YOUTUBE_CALLBACK_PATH}`,
    },
    running: Boolean(lock && now - lock.startedAt < SYNC_LOCK_TTL_MS),
    sources: sources.map((source) => ({
      applePlaylistId: source.applePlaylistId,
      id: source.id,
      name: source.name,
      spotifyPlaylistId:
        source.spotifyPlaylistId ??
        targets[source.id]?.spotifyPlaylistId ??
        null,
      youtubePlaylistId:
        source.youtubePlaylistId ??
        targets[source.id]?.youtubePlaylistId ??
        null,
    })),
    spotify: {
      authorised: Boolean(spotifyRefresh?.trim()),
      configured:
        present(env.SPOTIFY_CLIENT_ID) && present(env.SPOTIFY_CLIENT_SECRET),
    },
    youtubeQuota: {
      day: quota.day,
      searchLimit: YOUTUBE_SEARCH_DAILY_LIMIT,
      searches: quota.searches,
      writeLimit: YOUTUBE_WRITE_DAILY_LIMIT,
      writeUnits: quota.writeUnits,
    },
  };
};
