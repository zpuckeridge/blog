import type { APIRoute } from "astro";

import {
  adminJson,
  requirePlaylistAdmin,
} from "@/lib/playlist-sync/admin-http";
import { oauthStateKey } from "@/lib/playlist-sync/kv";
import {
  createOauthState,
  youtubeAuthorizeUrl,
} from "@/lib/playlist-sync/oauth";
import { YOUTUBE_CALLBACK_PATH } from "@/lib/playlist-sync/status";
import { getSiteUrl } from "@/lib/site";
import { workersEnv } from "@/lib/workers-env";

export const POST: APIRoute = async ({ request }) => {
  const denied = await requirePlaylistAdmin(request);
  if (denied) {
    return denied;
  }

  const kv = workersEnv.LOCATION_KV;
  const clientId = workersEnv.GOOGLE_CLIENT_ID?.trim();
  if (!kv || !clientId || !workersEnv.GOOGLE_CLIENT_SECRET?.trim()) {
    return adminJson({ error: "YouTube Music is not configured." }, 503);
  }

  const state = createOauthState();
  const redirectUri = `${getSiteUrl()}${YOUTUBE_CALLBACK_PATH}`;
  await kv.put(
    oauthStateKey(state),
    JSON.stringify({
      createdAt: Date.now(),
      provider: "youtube",
      redirectUri,
    })
  );

  return adminJson({ url: youtubeAuthorizeUrl(clientId, redirectUri, state) });
};
