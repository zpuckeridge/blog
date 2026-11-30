import type { APIRoute } from "astro";

import {
  adminPage,
  clearOauthState,
  limitCallback,
  loadOauthState,
} from "@/lib/playlist-sync/admin-http";
import { YOUTUBE_REFRESH_KEY } from "@/lib/playlist-sync/kv";
import { exchangeGoogleCode } from "@/lib/playlist-sync/oauth";
import { workersEnv } from "@/lib/workers-env";

export const GET: APIRoute = async ({ request, url }) => {
  const limited = limitCallback(request);
  if (limited) {
    return limited;
  }

  const kv = workersEnv.LOCATION_KV;
  if (!kv) {
    return adminPage(
      "Playlist sync is not configured",
      "Playlist sync is not configured on this server.",
      503
    );
  }

  if (url.searchParams.get("error")) {
    return adminPage(
      "YouTube Music was not connected",
      "Access was not granted. Start the connection again when you are ready."
    );
  }

  const state = url.searchParams.get("state") ?? "";
  const record = await loadOauthState(kv, state, "youtube");
  if (!record) {
    return adminPage(
      "Sign-in link expired",
      "That sign-in link has expired or was already used. Start the connection again.",
      400
    );
  }

  const clientId = workersEnv.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = workersEnv.GOOGLE_CLIENT_SECRET?.trim();
  const code = url.searchParams.get("code")?.trim() ?? "";
  if (!clientId || !clientSecret || !code) {
    return adminPage(
      "YouTube Music was not connected",
      "Google did not return an authorisation code.",
      400
    );
  }

  const tokens = await exchangeGoogleCode(
    clientId,
    clientSecret,
    code,
    record.redirectUri
  );
  if (tokens.kind !== "ok" || !tokens.refreshToken) {
    return adminPage(
      "YouTube Music was not connected",
      "Google did not grant a refresh token. Start the connection again and approve access.",
      400
    );
  }

  await kv.put(YOUTUBE_REFRESH_KEY, tokens.refreshToken);
  await clearOauthState(kv, state);
  return adminPage(
    "YouTube Music is connected",
    "YouTube Music is connected. You can close this tab."
  );
};
