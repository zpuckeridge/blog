import type { APIRoute } from "astro";

import {
  adminJson,
  requirePlaylistAdmin,
} from "@/lib/playlist-sync/admin-http";
import { oauthStateKey } from "@/lib/playlist-sync/kv";
import {
  createOauthState,
  spotifyAuthorizeUrl,
} from "@/lib/playlist-sync/oauth";
import { SPOTIFY_CALLBACK_PATH } from "@/lib/playlist-sync/status";
import { getSiteUrl } from "@/lib/site";
import { workersEnv } from "@/lib/workers-env";

export const POST: APIRoute = async ({ request }) => {
  const denied = await requirePlaylistAdmin(request);
  if (denied) {
    return denied;
  }

  const kv = workersEnv.LOCATION_KV;
  const clientId = workersEnv.SPOTIFY_CLIENT_ID?.trim();
  if (!kv || !clientId || !workersEnv.SPOTIFY_CLIENT_SECRET?.trim()) {
    return adminJson({ error: "Spotify is not configured." }, 503);
  }

  const state = createOauthState();
  const redirectUri = `${getSiteUrl()}${SPOTIFY_CALLBACK_PATH}`;
  await kv.put(
    oauthStateKey(state),
    JSON.stringify({
      createdAt: Date.now(),
      provider: "spotify",
      redirectUri,
    })
  );

  return adminJson({ url: spotifyAuthorizeUrl(clientId, redirectUri, state) });
};
