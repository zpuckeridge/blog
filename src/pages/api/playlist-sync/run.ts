import type { APIRoute } from "astro";

import {
  adminJson,
  requirePlaylistAdmin,
} from "@/lib/playlist-sync/admin-http";
import { asRecord, asString, parseJson } from "@/lib/playlist-sync/http";
import { queuePlaylistSync } from "@/lib/playlist-sync/schedule";
import { workersEnv } from "@/lib/workers-env";

export const POST: APIRoute = async ({ request }) => {
  const denied = await requirePlaylistAdmin(request);
  if (denied) {
    return denied;
  }

  const kv = workersEnv.LOCATION_KV;
  if (!kv) {
    return adminJson({ error: "Playlist sync is not configured." }, 503);
  }

  const text = await request.text();
  let sourceId: string | undefined;
  if (text.trim()) {
    const body = asRecord(parseJson(text));
    if (!body) {
      return adminJson({ error: "The request body must be JSON." }, 400);
    }

    sourceId = asString(body.sourceId) ?? undefined;
  }

  const queued = await queuePlaylistSync(kv, Date.now(), sourceId);
  if (!queued.queued) {
    return adminJson(
      { error: "A sync is already running.", queued: false },
      409
    );
  }

  return adminJson(
    { nextScheduledRun: queued.nextScheduledRun, queued: true },
    202
  );
};
