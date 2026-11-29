import {
  asRecord,
  asString,
  bytesToHex,
  readResponseJson,
} from "@/lib/playlist-sync/http";

export const SPOTIFY_SCOPES = [
  "playlist-read-private",
  "playlist-modify-private",
  "playlist-modify-public",
].join(" ");

export const YOUTUBE_SCOPE = "https://www.googleapis.com/auth/youtube";

const SPOTIFY_AUTHORIZE = "https://accounts.spotify.com/authorize";
const SPOTIFY_TOKEN = "https://accounts.spotify.com/api/token";
const GOOGLE_AUTHORIZE = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN = "https://oauth2.googleapis.com/token";

const STATE_BYTES = 32;

export const createOauthState = (): string => {
  const bytes = new Uint8Array(STATE_BYTES);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
};

export const isOauthState = (value: string): boolean =>
  /^[0-9a-f]{64}$/u.test(value);

export const spotifyAuthorizeUrl = (
  clientId: string,
  redirectUri: string,
  state: string
): string => {
  const url = new URL(SPOTIFY_AUTHORIZE);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", SPOTIFY_SCOPES);
  url.searchParams.set("show_dialog", "true");
  url.searchParams.set("state", state);
  return url.toString();
};

export const youtubeAuthorizeUrl = (
  clientId: string,
  redirectUri: string,
  state: string
): string => {
  const url = new URL(GOOGLE_AUTHORIZE);
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("include_granted_scopes", "true");
  url.searchParams.set("prompt", "consent");
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", YOUTUBE_SCOPE);
  url.searchParams.set("state", state);
  return url.toString();
};

export interface RefreshSuccess {
  accessToken: string;
  kind: "ok";
  refreshToken: string | null;
}

export type TokenResult =
  | RefreshSuccess
  | { kind: "error"; status: number }
  | { kind: "rejected" };

const tokenFromBody = (body: unknown): TokenResult => {
  const record = asRecord(body);
  const accessToken = asString(record?.access_token);
  if (!accessToken) {
    const error = asString(record?.error);
    if (error === "invalid_grant") {
      return { kind: "rejected" };
    }

    return { kind: "error", status: 200 };
  }

  return {
    accessToken,
    kind: "ok",
    refreshToken: asString(record?.refresh_token),
  };
};

const postForm = async (
  url: string,
  body: URLSearchParams,
  authorization: string | null
): Promise<TokenResult> => {
  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
  };
  if (authorization) {
    headers.Authorization = authorization;
  }

  const response = await fetch(url, { body, headers, method: "POST" });
  if (response.status === 400 || response.status === 401) {
    const parsed = tokenFromBody(await readResponseJson(response));
    return parsed.kind === "ok" ? { kind: "rejected" } : parsed;
  }

  if (!response.ok) {
    return { kind: "error", status: response.status };
  }

  return tokenFromBody(await readResponseJson(response));
};

const spotifyBasic = (clientId: string, clientSecret: string): string => {
  const bytes = new TextEncoder().encode(`${clientId}:${clientSecret}`);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCodePoint(byte);
  }

  return `Basic ${btoa(binary)}`;
};

export const exchangeSpotifyCode = (
  clientId: string,
  clientSecret: string,
  code: string,
  redirectUri: string
): Promise<TokenResult> => {
  const body = new URLSearchParams({
    code,
    grant_type: "authorization_code",
    redirect_uri: redirectUri,
  });
  return postForm(SPOTIFY_TOKEN, body, spotifyBasic(clientId, clientSecret));
};

export const refreshSpotifyToken = (
  clientId: string,
  clientSecret: string,
  refreshToken: string
): Promise<TokenResult> => {
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: refreshToken,
  });
  return postForm(SPOTIFY_TOKEN, body, spotifyBasic(clientId, clientSecret));
};

export const exchangeGoogleCode = (
  clientId: string,
  clientSecret: string,
  code: string,
  redirectUri: string
): Promise<TokenResult> => {
  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    code,
    grant_type: "authorization_code",
    redirect_uri: redirectUri,
  });
  return postForm(GOOGLE_TOKEN, body, null);
};

export const refreshGoogleToken = (
  clientId: string,
  clientSecret: string,
  refreshToken: string
): Promise<TokenResult> => {
  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: "refresh_token",
    refresh_token: refreshToken,
  });
  return postForm(GOOGLE_TOKEN, body, null);
};
