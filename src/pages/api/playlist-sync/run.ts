import type { APIRoute } from "astro";

import { waitUntilFromLocals } from "@/lib/html-cache";
import {
  adminJson,
  requirePlaylistAdmin,
} from "@/lib/playlist-sync/admin-http";
import { asRecord, asString, parseJson } from "@/lib/playlist-sync/http";
import { beginPlaylistSync } from "@/lib/playlist-sync/sync";
import { workersEnv } from "@/lib/workers-env";

export const POST: APIRoute = async ({ locals, request }) => {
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

  const begun = await beginPlaylistSync(kv, workersEnv, Date.now(), sourceId);
  if (!begun.started) {
    return adminJson(
      { error: "A sync is already running.", started: false },
      409
    );
  }

  // The batch keeps running after this response. Without waitUntil, finish
  // first so the lock is released in this request.
  const waitUntil = waitUntilFromLocals(locals);
  if (waitUntil) {
    waitUntil(begun.done);
  } else {
    await begun.done;
  }

  return adminJson({ started: true }, 202);
};
