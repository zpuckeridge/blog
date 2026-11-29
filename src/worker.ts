import { handle } from "@astrojs/cloudflare/handler";

import { PLAYLIST_SYNC_CRON } from "@/lib/playlist-sync/limits";
import { syncPlaylists } from "@/lib/playlist-sync/sync";
import { recordAppleMusicRecent } from "@/lib/record-apple-music-recent";
import { recordStatusSample } from "@/lib/status-history";

const APPLE_MUSIC_CRON = "*/30 * * * *";

export { ActivityFeedStore } from "@/lib/activity-feed-store";

export default {
  fetch: handle,

  async scheduled(
    _controller: ScheduledController,
    env: Cloudflare.Env
  ): Promise<void> {
    const kv = env.LOCATION_KV;
    if (!kv) {
      console.error("LOCATION_KV is not configured; skipping scheduled poll");
      return;
    }

    try {
      if (_controller.cron === PLAYLIST_SYNC_CRON) {
        const playlistResult = await syncPlaylists(
          kv,
          env,
          _controller.scheduledTime
        );
        if (playlistResult.lockSkipped) {
          console.log("Playlist sync skipped because another sync is running");
        } else {
          console.log(
            `Playlist sync finished for ${playlistResult.playlists.length} playlist(s)`
          );
        }

        return;
      }

      if (_controller.cron === APPLE_MUSIC_CRON) {
        const appleResult = await recordAppleMusicRecent(
          kv,
          env,
          _controller.scheduledTime
        );

        if (appleResult.baselineOnly) {
          console.log("Apple Music poll stored baseline track list");
        } else if (appleResult.skippedAuth) {
          console.warn("Apple Music poll skipped (missing or rejected token)");
        } else if (appleResult.skippedEmptyPoll) {
          console.warn("Apple Music poll kept baseline (empty API response)");
        } else if (appleResult.ingested > 0) {
          console.log(
            `Apple Music poll ingested ${appleResult.ingested} track(s)`
          );
        }

        return;
      }

      const statusResult = await recordStatusSample(
        kv,
        _controller.scheduledTime
      );

      if (statusResult.recorded) {
        console.log("Recorded status history sample");
      }
    } catch (error) {
      console.error("Scheduled worker poll failed", error);
      throw error;
    }
  },
};

interface ScheduledController {
  cron: string;
  scheduledTime: number;
}
