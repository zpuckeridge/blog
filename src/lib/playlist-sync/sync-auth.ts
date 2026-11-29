import {
  SPOTIFY_REFRESH_KEY,
  YOUTUBE_REFRESH_KEY,
} from "@/lib/playlist-sync/kv";
import type { TokenResult } from "@/lib/playlist-sync/oauth";
import {
  refreshGoogleToken,
  refreshSpotifyToken,
} from "@/lib/playlist-sync/oauth";
import type {
  PlaylistSyncKv,
  ServiceSyncResult,
} from "@/lib/playlist-sync/types";

export interface PlaylistSyncCredentials {
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  SPOTIFY_CLIENT_ID?: string;
  SPOTIFY_CLIENT_SECRET?: string;
}

export interface ServiceAuth {
  auth: ServiceSyncResult["auth"];
  error: string | null;
  token: string | null;
}

const missingAuth = (): ServiceAuth => ({
  auth: "missing",
  error: null,
  token: null,
});

const refreshStoredToken = async (
  kv: PlaylistSyncKv,
  refreshKey: string,
  refreshToken: string,
  refresh: (token: string) => Promise<TokenResult>
): Promise<ServiceAuth> => {
  const result = await refresh(refreshToken);
  if (result.kind === "rejected") {
    await kv.delete(refreshKey);
    return {
      auth: "rejected",
      error: "The saved authorisation was rejected. Connect the account again.",
      token: null,
    };
  }

  if (result.kind === "error") {
    return {
      auth: "ok",
      error: `Token refresh returned ${result.status}.`,
      token: null,
    };
  }

  if (result.refreshToken) {
    await kv.put(refreshKey, result.refreshToken);
  }

  return { auth: "ok", error: null, token: result.accessToken };
};

const authorise = async (
  kv: PlaylistSyncKv,
  refreshKey: string,
  clientId: string | undefined,
  clientSecret: string | undefined,
  refresh: (token: string) => Promise<TokenResult>
): Promise<ServiceAuth> => {
  const id = clientId?.trim();
  const secret = clientSecret?.trim();
  const storedRaw = await kv.get(refreshKey);
  const stored = storedRaw?.trim() ?? "";
  if (!id || !secret || !stored) {
    return missingAuth();
  }

  return refreshStoredToken(kv, refreshKey, stored, refresh);
};

export const authoriseSpotify = (
  kv: PlaylistSyncKv,
  env: PlaylistSyncCredentials
): Promise<ServiceAuth> =>
  authorise(
    kv,
    SPOTIFY_REFRESH_KEY,
    env.SPOTIFY_CLIENT_ID,
    env.SPOTIFY_CLIENT_SECRET,
    (token) =>
      refreshSpotifyToken(
        env.SPOTIFY_CLIENT_ID?.trim() ?? "",
        env.SPOTIFY_CLIENT_SECRET?.trim() ?? "",
        token
      )
  );

export const authoriseYoutube = (
  kv: PlaylistSyncKv,
  env: PlaylistSyncCredentials
): Promise<ServiceAuth> =>
  authorise(
    kv,
    YOUTUBE_REFRESH_KEY,
    env.GOOGLE_CLIENT_ID,
    env.GOOGLE_CLIENT_SECRET,
    (token) =>
      refreshGoogleToken(
        env.GOOGLE_CLIENT_ID?.trim() ?? "",
        env.GOOGLE_CLIENT_SECRET?.trim() ?? "",
        token
      )
  );
