import { MIRROR_DESCRIPTION } from "@/lib/playlist-sync/config";
import {
  asFiniteNumber,
  asRecord,
  asString,
  readResponseJson,
  serviceStatusError,
} from "@/lib/playlist-sync/http";
import {
  SPOTIFY_SEARCH_LIMIT,
  SPOTIFY_WRITE_CHUNK,
  STOREFRONT_MARKET,
} from "@/lib/playlist-sync/limits";
import { normaliseIsrc } from "@/lib/playlist-sync/normalise";
import type { MatchCandidate } from "@/lib/playlist-sync/types";

const SPOTIFY_API = "https://api.spotify.com/v1";
const PAGE_CAP = 40;

const playlistReadLimitError = (): Error =>
  new Error(
    `Spotify playlist has more than ${PAGE_CAP * 50} items; increase PAGE_CAP or trim the playlist.`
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
  query: string
): Promise<MatchCandidate[]> => {
  const url = new URL(`${SPOTIFY_API}/search`);
  url.searchParams.set("limit", String(SPOTIFY_SEARCH_LIMIT));
  url.searchParams.set("market", STOREFRONT_MARKET);
  url.searchParams.set("q", query);
  url.searchParams.set("type", "track");
  const body = await expectOk(
    await spotifyRead(url.toString(), accessToken),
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
  pages: number
): Promise<string[]> => {
  if (!url) {
    return ids;
  }

  if (pages >= PAGE_CAP) {
    throw playlistReadLimitError();
  }

  const response = await spotifyRead(url, accessToken);
  const page = playlistItemIds(await expectOk(response, "Spotify"));
  ids.push(...page.ids);
  if (page.next && pages + 1 >= PAGE_CAP) {
    throw playlistReadLimitError();
  }

  return readSpotifyPages(accessToken, page.next, ids, pages + 1);
};

export const readSpotifyTrackIds = (
  accessToken: string,
  playlistId: string
): Promise<string[]> => {
  const first = new URL(
    `${SPOTIFY_API}/playlists/${encodeURIComponent(playlistId)}/items`
  );
  first.searchParams.set("limit", "50");
  first.searchParams.set("market", STOREFRONT_MARKET);
  return readSpotifyPages(accessToken, first.toString(), [], 0);
};

export const createSpotifyPlaylist = async (
  accessToken: string,
  name: string
): Promise<string> => {
  const body = await expectOk(
    await spotifyWrite(`${SPOTIFY_API}/me/playlists`, accessToken, "POST", {
      description: MIRROR_DESCRIPTION,
      name,
      public: false,
    }),
    "Spotify"
  );
  const id = asString(asRecord(body)?.id);
  if (!id) {
    throw serviceStatusError("Spotify", 502);
  }

  return id;
};

const writeSpotifyChunks = async (
  accessToken: string,
  endpoint: string,
  uris: readonly string[],
  index: number
): Promise<void> => {
  if (index >= uris.length) {
    return;
  }

  const chunk = uris.slice(index, index + SPOTIFY_WRITE_CHUNK);
  const method = index === 0 ? "PUT" : "POST";
  const response = await spotifyWrite(endpoint, accessToken, method, {
    uris: chunk,
  });
  await expectOk(response, "Spotify");
  await writeSpotifyChunks(
    accessToken,
    endpoint,
    uris,
    index + SPOTIFY_WRITE_CHUNK
  );
};

export const writeSpotifyTrackIds = async (
  accessToken: string,
  playlistId: string,
  trackIds: readonly string[],
  restoreTrackIds?: readonly string[]
): Promise<void> => {
  const uris = trackIds.map((id) => `spotify:track:${id}`);
  const endpoint = `${SPOTIFY_API}/playlists/${encodeURIComponent(playlistId)}/items`;
  try {
    await writeSpotifyChunks(accessToken, endpoint, uris, 0);
  } catch (error) {
    if (restoreTrackIds && restoreTrackIds.length > 0) {
      try {
        const restoreUris = restoreTrackIds.map((id) => `spotify:track:${id}`);
        await writeSpotifyChunks(accessToken, endpoint, restoreUris, 0);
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
