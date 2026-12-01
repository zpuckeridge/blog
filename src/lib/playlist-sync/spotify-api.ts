import { pauseFor, syncBudgetError } from "@/lib/playlist-sync/budget";
import { MIRROR_DESCRIPTION } from "@/lib/playlist-sync/config";
import {
  asFiniteNumber,
  asRecord,
  asString,
  readResponseJson,
  serviceStatusError,
} from "@/lib/playlist-sync/http";
import {
  SPOTIFY_PLAYLIST_MAX_PAGES,
  SPOTIFY_RETRY_BASE_MS,
  SPOTIFY_RETRY_MAX_MS,
  SPOTIFY_SEARCH_LIMIT,
  SPOTIFY_WRITE_ATTEMPTS,
  SPOTIFY_WRITE_CHUNK,
  STOREFRONT_MARKET,
} from "@/lib/playlist-sync/limits";
import { normaliseIsrc } from "@/lib/playlist-sync/normalise";
import type { MatchCandidate } from "@/lib/playlist-sync/types";

const SPOTIFY_API = "https://api.spotify.com/v1";
const SPOTIFY_PAGE_SIZE = 50;

const playlistReadLimitError = (): Error =>
  new Error(
    `Spotify playlist has more than ${SPOTIFY_PLAYLIST_MAX_PAGES * SPOTIFY_PAGE_SIZE} items; increase SPOTIFY_PLAYLIST_MAX_PAGES or trim the playlist.`
  );

const spotifyHeaders = (accessToken: string): HeadersInit => ({
  Authorization: `Bearer ${accessToken}`,
  "Content-Type": "application/json",
});

const spotifyRead = (url: string, accessToken: string): Promise<Response> =>
  fetch(url, { headers: spotifyHeaders(accessToken), method: "GET" });

const spotifyWrite = (
  url: string,
  accessToken: string,
  method: "POST" | "PUT",
  body: unknown
): Promise<Response> =>
  fetch(url, {
    body: JSON.stringify(body),
    headers: spotifyHeaders(accessToken),
    method,
  });

const expectOk = (response: Response, service: string): Promise<unknown> => {
  if (!response.ok) {
    throw serviceStatusError(service, response.status);
  }

  return readResponseJson(response);
};

const candidateFromSpotifyTrack = (value: unknown): MatchCandidate | null => {
  const track = asRecord(value);
  const id = asString(track?.id);
  const title = asString(track?.name);
  if (!track || !id || !title) {
    return null;
  }

  const artists: string[] = [];
  if (Array.isArray(track.artists)) {
    for (const artist of track.artists) {
      const name = asString(asRecord(artist)?.name);
      if (name) {
        artists.push(name);
      }
    }
  }

  return {
    artist: artists.join(", "),
    durationMs: asFiniteNumber(track.duration_ms),
    id,
    isrc: normaliseIsrc(asString(asRecord(track.external_ids)?.isrc)),
    officialAudio: false,
    title,
  };
};

const cleanSpotifyQuery = (value: string): string =>
  value.replaceAll('"', "").slice(0, 80);

export const spotifyIsrcQuery = (isrc: string): string => `isrc:${isrc}`;

export const spotifyFuzzyQuery = (title: string, artist: string): string =>
  `track:"${cleanSpotifyQuery(title)}" artist:"${cleanSpotifyQuery(artist)}"`;

export const searchSpotifyTracks = async (
  accessToken: string,
  query: string,
  options?: SpotifyWriteOptions
): Promise<MatchCandidate[]> => {
  const url = new URL(`${SPOTIFY_API}/search`);
  url.searchParams.set("limit", String(SPOTIFY_SEARCH_LIMIT));
  url.searchParams.set("market", STOREFRONT_MARKET);
  url.searchParams.set("q", query);
  url.searchParams.set("type", "track");
  const body = await expectOk(
    await spotifyReadRetry(url.toString(), accessToken, options),
    "Spotify"
  );
  const items = asRecord(asRecord(body)?.tracks)?.items;
  const candidates: MatchCandidate[] = [];
  if (!Array.isArray(items)) {
    return candidates;
  }

  for (const item of items) {
    const candidate = candidateFromSpotifyTrack(item);
    if (candidate) {
      candidates.push(candidate);
    }
  }

  return candidates;
};

const trackIdFromPlaylistItem = (value: unknown): string | null => {
  const record = asRecord(value);
  const resource = asRecord(record?.item) ?? asRecord(record?.track);
  if (!resource) {
    return null;
  }

  const type = asString(resource.type);
  if (type && type !== "track") {
    return null;
  }

  return asString(resource.id);
};

const playlistItemIds = (
  body: unknown
): { ids: string[]; next: string | null } => {
  const record = asRecord(body);
  const nested = asRecord(record?.items);
  const items = Array.isArray(record?.items) ? record.items : nested?.items;
  const ids: string[] = [];
  if (Array.isArray(items)) {
    for (const item of items) {
      const id = trackIdFromPlaylistItem(item);
      if (id) {
        ids.push(id);
      }
    }
  }

  return {
    ids,
    next: asString(record?.next) ?? asString(nested?.next),
  };
};

const readSpotifyPages = async (
  accessToken: string,
  url: string | null,
  ids: string[],
  pages: number,
  options?: SpotifyWriteOptions
): Promise<string[]> => {
  if (!url) {
    return ids;
  }

  if (pages >= SPOTIFY_PLAYLIST_MAX_PAGES) {
    throw playlistReadLimitError();
  }

  const response = await spotifyReadRetry(url, accessToken, options);
  const page = playlistItemIds(await expectOk(response, "Spotify"));
  ids.push(...page.ids);
  if (page.next && pages + 1 >= SPOTIFY_PLAYLIST_MAX_PAGES) {
    throw playlistReadLimitError();
  }

  return readSpotifyPages(accessToken, page.next, ids, pages + 1, options);
};

export const readSpotifyTrackIds = (
  accessToken: string,
  playlistId: string,
  options?: SpotifyWriteOptions
): Promise<string[]> => {
  const first = new URL(
    `${SPOTIFY_API}/playlists/${encodeURIComponent(playlistId)}/items`
  );
  first.searchParams.set("limit", "50");
  first.searchParams.set("market", STOREFRONT_MARKET);
  return readSpotifyPages(accessToken, first.toString(), [], 0, options);
};

const defaultClock = (): number => Date.now();

const retryableStatus = (status: number): boolean =>
  status === 429 || status >= 500;

/** Wait before another try. Retry-After wins; otherwise the wait doubles. */
export const spotifyRetryDelayMs = (
  retryAfter: string | null,
  attempt: number,
  now: number
): number => {
  const header = retryAfter?.trim() ?? "";
  if (header) {
    const seconds = Number(header);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.round(seconds * 1000);
    }

    const when = Date.parse(header);
    if (Number.isFinite(when)) {
      return Math.max(0, when - now);
    }
  }

  return Math.min(
    SPOTIFY_RETRY_MAX_MS,
    SPOTIFY_RETRY_BASE_MS * 2 ** Math.min(attempt, 4)
  );
};

export interface SpotifyWriteOptions {
  clock?: () => number;
  deadlineMs?: number;
  onProgress?: (written: number) => Promise<void>;
  pause?: (ms: number) => Promise<void>;
  /** Track ids already written. Later chunks are appended, not replaced. */
  startIndex?: number;
}

interface SpotifyRequest {
  body?: unknown;
  clock: () => number;
  deadlineMs?: number;
  method: "GET" | "POST" | "PUT";
  pause: (ms: number) => Promise<void>;
  token: string;
  url: string;
}

const pauseForRetry = async (
  response: Response,
  attempt: number,
  request: SpotifyRequest
): Promise<void> => {
  const delay = spotifyRetryDelayMs(
    response.headers.get("Retry-After"),
    attempt,
    request.clock()
  );
  if (
    request.deadlineMs !== undefined &&
    request.clock() + delay > request.deadlineMs
  ) {
    await response.body?.cancel();
    throw syncBudgetError();
  }

  await response.body?.cancel();
  await request.pause(delay);
};

const sendSpotify = (request: SpotifyRequest): Promise<Response> => {
  if (request.method === "GET") {
    return spotifyRead(request.url, request.token);
  }

  return spotifyWrite(request.url, request.token, request.method, request.body);
};

const spotifyRetry = async (
  request: SpotifyRequest,
  attempt = 0
): Promise<Response> => {
  const response = await sendSpotify(request);
  if (
    !retryableStatus(response.status) ||
    attempt >= SPOTIFY_WRITE_ATTEMPTS - 1
  ) {
    return response;
  }

  await pauseForRetry(response, attempt, request);
  return spotifyRetry(request, attempt + 1);
};

const spotifyReadRetry = (
  url: string,
  accessToken: string,
  options?: SpotifyWriteOptions
): Promise<Response> => {
  const settings = writeOptions(options);
  return spotifyRetry({
    clock: settings.clock,
    deadlineMs: settings.deadlineMs,
    method: "GET",
    pause: settings.pause,
    token: accessToken,
    url,
  });
};

const writeOptions = (
  options?: SpotifyWriteOptions
): Required<Pick<SpotifyWriteOptions, "clock" | "pause">> &
  SpotifyWriteOptions => ({
  clock: options?.clock ?? defaultClock,
  deadlineMs: options?.deadlineMs,
  onProgress: options?.onProgress,
  pause: options?.pause ?? pauseFor,
  startIndex: options?.startIndex,
});

export const createSpotifyPlaylist = async (
  accessToken: string,
  name: string,
  options?: SpotifyWriteOptions
): Promise<string> => {
  const settings = writeOptions(options);
  const body = await expectOk(
    await spotifyRetry({
      body: {
        description: MIRROR_DESCRIPTION,
        name,
        public: false,
      },
      clock: settings.clock,
      deadlineMs: settings.deadlineMs,
      method: "POST",
      pause: settings.pause,
      token: accessToken,
      url: `${SPOTIFY_API}/me/playlists`,
    }),
    "Spotify"
  );
  const id = asString(asRecord(body)?.id);
  if (!id) {
    throw serviceStatusError("Spotify", 502);
  }

  return id;
};

export const readSpotifyPlaylistName = async (
  accessToken: string,
  playlistId: string,
  options?: SpotifyWriteOptions
): Promise<string | null> => {
  const url = new URL(
    `${SPOTIFY_API}/playlists/${encodeURIComponent(playlistId)}`
  );
  url.searchParams.set("fields", "name");
  const body = await expectOk(
    await spotifyReadRetry(url.toString(), accessToken, options),
    "Spotify"
  );
  return asString(asRecord(body)?.name);
};

export const renameSpotifyPlaylist = async (
  accessToken: string,
  playlistId: string,
  name: string,
  options?: SpotifyWriteOptions
): Promise<void> => {
  const settings = writeOptions(options);
  await expectOk(
    await spotifyRetry({
      body: { name },
      clock: settings.clock,
      deadlineMs: settings.deadlineMs,
      method: "PUT",
      pause: settings.pause,
      token: accessToken,
      url: `${SPOTIFY_API}/playlists/${encodeURIComponent(playlistId)}`,
    }),
    "Spotify"
  );
};

const restoreSpotifyTracks = async (
  request: SpotifyRequest,
  uris: readonly string[],
  index: number
): Promise<void> => {
  if (index >= uris.length) {
    return;
  }

  const chunk = uris.slice(index, index + SPOTIFY_WRITE_CHUNK);
  const response = await spotifyRetry({
    ...request,
    body: { uris: chunk },
    method: index === 0 ? "PUT" : "POST",
  });
  await expectOk(response, "Spotify");
  await restoreSpotifyTracks(request, uris, index + chunk.length);
};

const writeSpotifyChunks = async (
  request: SpotifyRequest,
  uris: readonly string[],
  index: number,
  settings: SpotifyWriteOptions & { clock: () => number }
): Promise<void> => {
  if (index >= uris.length) {
    return;
  }

  if (
    settings.deadlineMs !== undefined &&
    settings.clock() >= settings.deadlineMs
  ) {
    throw syncBudgetError();
  }

  const chunk = uris.slice(index, index + SPOTIFY_WRITE_CHUNK);
  const response = await spotifyRetry({
    ...request,
    body: { uris: chunk },
    method: index === 0 ? "PUT" : "POST",
  });
  await expectOk(response, "Spotify");
  const written = index + chunk.length;
  if (settings.onProgress) {
    await settings.onProgress(written);
  }

  await writeSpotifyChunks(request, uris, written, settings);
};

export const writeSpotifyTrackIds = async (
  accessToken: string,
  playlistId: string,
  trackIds: readonly string[],
  restoreTrackIds?: readonly string[],
  options?: SpotifyWriteOptions
): Promise<void> => {
  const settings = writeOptions(options);
  const uris = trackIds.map((id) => `spotify:track:${id}`);
  const endpoint = `${SPOTIFY_API}/playlists/${encodeURIComponent(playlistId)}/items`;
  const index = Math.min(
    uris.length,
    Math.max(0, Math.trunc(settings.startIndex ?? 0))
  );
  const request: SpotifyRequest = {
    clock: settings.clock,
    deadlineMs: settings.deadlineMs,
    method: "POST",
    pause: settings.pause,
    token: accessToken,
    url: endpoint,
  };
  try {
    await writeSpotifyChunks(request, uris, index, settings);
  } catch (error) {
    if (restoreTrackIds && restoreTrackIds.length > 0 && !settings.onProgress) {
      try {
        const restoreUris = restoreTrackIds.map((id) => `spotify:track:${id}`);
        await restoreSpotifyTracks(request, restoreUris, 0);
      } catch (restoreError) {
        console.error(
          "Spotify playlist restore failed",
          restoreError instanceof Error ? restoreError.message : "unknown"
        );
      }
    }

    throw error;
  }
};
