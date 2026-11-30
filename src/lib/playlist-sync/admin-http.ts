import { jsonNoStore } from "@/lib/json-response";
import { secretsMatch } from "@/lib/playlist-sync/http";
import { oauthStateKey, parseOauthState } from "@/lib/playlist-sync/kv";
import { OAUTH_STATE_TTL_MS } from "@/lib/playlist-sync/limits";
import { isOauthState } from "@/lib/playlist-sync/oauth";
import type {
  OauthStateRecord,
  PlaylistSyncKv,
} from "@/lib/playlist-sync/types";
import {
  enforceRateLimit,
  getRequestClientKey,
} from "@/lib/request-rate-limit";
import { workersEnv } from "@/lib/workers-env";

const BEARER_PREFIX = "Bearer ";

const escapeHtml = (value: string): string =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

export const adminJson = (
  body: unknown,
  status = 200,
  headers?: Record<string, string>
): Response =>
  jsonNoStore(body, {
    headers: {
      "X-Robots-Tag": "noindex",
      ...headers,
    },
    status,
  });

export const adminPage = (
  heading: string,
  message: string,
  status = 200
): Response =>
  new Response(
    `<!DOCTYPE html><html lang="en-AU"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>${escapeHtml(heading)}</title></head><body><h1>${escapeHtml(heading)}</h1><p>${escapeHtml(message)}</p></body></html>`,
    {
      headers: {
        "Cache-Control": "no-store",
        "Content-Type": "text/html; charset=utf-8",
        "X-Robots-Tag": "noindex",
      },
      status,
    }
  );

export const requirePlaylistAdmin = async (
  request: Request
): Promise<Response | null> => {
  const secret = workersEnv.PLAYLIST_SYNC_ADMIN_SECRET?.trim();
  if (!secret || !workersEnv.LOCATION_KV) {
    return adminJson({ error: "Playlist sync is not configured." }, 503);
  }

  const rateLimit = enforceRateLimit({
    bucket: "playlist-sync-admin",
    key: getRequestClientKey(request),
    limit: 30,
    windowMs: 60_000,
  });
  if (rateLimit.limited) {
    return adminJson({ error: "Too many requests. Try again later." }, 429, {
      "Retry-After": String(rateLimit.retryAfterSeconds),
    });
  }

  const header = request.headers.get("Authorization") ?? "";
  const provided = header.startsWith(BEARER_PREFIX)
    ? header.slice(BEARER_PREFIX.length).trim()
    : "";
  if (!(await secretsMatch(provided, secret))) {
    return adminJson({ error: "Unauthorised." }, 401);
  }

  return null;
};

export const limitCallback = (request: Request): Response | null => {
  const rateLimit = enforceRateLimit({
    bucket: "playlist-sync-callback",
    key: getRequestClientKey(request),
    limit: 30,
    windowMs: 60_000,
  });
  if (!rateLimit.limited) {
    return null;
  }

  return adminPage(
    "Too many requests",
    "Too many sign-in attempts. Try again later.",
    429
  );
};

/** Load a pending OAuth state without deleting it (single-use cleanup is on success). */
export const loadOauthState = async (
  kv: PlaylistSyncKv,
  state: string,
  provider: OauthStateRecord["provider"]
): Promise<OauthStateRecord | null> => {
  if (!isOauthState(state)) {
    return null;
  }

  const key = oauthStateKey(state);
  const record = parseOauthState(await kv.get(key));
  if (!record || record.provider !== provider) {
    return null;
  }

  if (Date.now() - record.createdAt > OAUTH_STATE_TTL_MS) {
    await kv.delete(key);
    return null;
  }

  return record;
};

export const clearOauthState = async (
  kv: PlaylistSyncKv,
  state: string
): Promise<void> => {
  if (!isOauthState(state)) {
    return;
  }

  await kv.delete(oauthStateKey(state));
};
