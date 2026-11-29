import type { APIRoute } from "astro";

import {
  adminJson,
  requirePlaylistAdmin,
} from "@/lib/playlist-sync/admin-http";
import { buildPlaylistSyncStatus } from "@/lib/playlist-sync/status";
import { workersEnv } from "@/lib/workers-env";

export const GET: APIRoute = async ({ request }) => {
  const denied = await requirePlaylistAdmin(request);
  if (denied) {
    return denied;
  }

  const kv = workersEnv.LOCATION_KV;
  if (!kv) {
    return adminJson({ error: "Playlist sync is not configured." }, 503);
  }

  return adminJson(await buildPlaylistSyncStatus(kv, workersEnv));
};
