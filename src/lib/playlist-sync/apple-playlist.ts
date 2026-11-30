import { APPLE_MUSIC_STOREFRONT } from "@/lib/apple-music-track";
import {
  asFiniteNumber,
  asRecord,
  asString,
  readResponseJson,
  serviceStatusError,
} from "@/lib/playlist-sync/http";
import {
  APPLE_PLAYLIST_MAX_PAGES,
  APPLE_PLAYLIST_PAGE_SIZE,
  CATALOG_ID_BATCH,
} from "@/lib/playlist-sync/limits";
import { normaliseIsrc } from "@/lib/playlist-sync/normalise";
import type { SourceTrack } from "@/lib/playlist-sync/types";

interface CatalogDetails {
  album: string | null;
  artist: string | null;
  durationMs: number | null;
  isrc: string | null;
  title: string | null;
}

const resolveAppleNext = (next: string): string =>
  next.startsWith("http") ? next : `https://api.music.apple.com${next}`;

const libraryPlaylist = (playlistId: string): boolean =>
  !playlistId.startsWith("pl.");

const playlistTracksUrl = (playlistId: string): string => {
  const id = encodeURIComponent(playlistId);
  if (libraryPlaylist(playlistId)) {
    return `https://api.music.apple.com/v1/me/library/playlists/${id}/tracks?include=catalog&limit=${APPLE_PLAYLIST_PAGE_SIZE}`;
  }

  return `https://api.music.apple.com/v1/catalog/${APPLE_MUSIC_STOREFRONT}/playlists/${id}/tracks?limit=${APPLE_PLAYLIST_PAGE_SIZE}`;
};

const positiveDuration = (value: unknown): number | null => {
  const duration = asFiniteNumber(value);
  return duration !== null && duration > 0 ? Math.round(duration) : null;
};

const catalogRelationship = (
  song: Record<string, unknown>
): Record<string, unknown> | null => {
  const relationships = asRecord(song.relationships);
  const catalog = asRecord(relationships?.catalog);
  const data = catalog?.data;
  if (!Array.isArray(data)) {
    return null;
  }

  return asRecord(data[0]);
};

const fieldText = (
  primary: Record<string, unknown> | null,
  extra: Record<string, unknown> | null,
  key: string
): string => asString(primary?.[key]) ?? asString(extra?.[key]) ?? "";

const fieldOptional = (
  primary: Record<string, unknown> | null,
  extra: Record<string, unknown> | null,
  key: string
): string | null => asString(primary?.[key]) ?? asString(extra?.[key]);

const catalogIdFromSong = (
  song: Record<string, unknown>,
  attributes: Record<string, unknown> | null,
  catalog: Record<string, unknown> | null,
  appleId: string
): string | null =>
  asString(asRecord(attributes?.playParams)?.catalogId) ??
  asString(catalog?.id) ??
  (song.type === "songs" ? appleId : null);

const durationFromSong = (
  attributes: Record<string, unknown> | null,
  catalogAttributes: Record<string, unknown> | null
): number | null =>
  positiveDuration(attributes?.durationInMillis) ??
  positiveDuration(catalogAttributes?.durationInMillis);

const isrcFromSong = (
  attributes: Record<string, unknown> | null,
  catalogAttributes: Record<string, unknown> | null
): string | null =>
  normaliseIsrc(asString(attributes?.isrc)) ??
  normaliseIsrc(asString(catalogAttributes?.isrc));

export const sourceTrackFromAppleSong = (
  value: unknown
): SourceTrack | null => {
  const song = asRecord(value);
  const appleId = asString(song?.id);
  if (!song || !appleId) {
    return null;
  }

  const attributes = asRecord(song.attributes);
  const catalog = catalogRelationship(song);
  const catalogAttributes = asRecord(catalog?.attributes);
  const title = fieldText(attributes, catalogAttributes, "name");
  const artist = fieldText(attributes, catalogAttributes, "artistName");
  if (!title || !artist) {
    return null;
  }

  return {
    album: fieldOptional(attributes, catalogAttributes, "albumName"),
    appleId,
    artist,
    catalogId: catalogIdFromSong(song, attributes, catalog, appleId),
    durationMs: durationFromSong(attributes, catalogAttributes),
    isrc: isrcFromSong(attributes, catalogAttributes),
    title,
  };
};

export const parseApplePlaylistPage = (
  body: unknown
): { next: string | null; tracks: SourceTrack[] } => {
  const record = asRecord(body);
  const data = record?.data;
  const tracks: SourceTrack[] = [];
  if (Array.isArray(data)) {
    for (const song of data) {
      const track = sourceTrackFromAppleSong(song);
      if (track) {
        tracks.push(track);
      }
    }
  }

  return {
    next: asString(record?.next),
    tracks,
  };
};

export const parseCatalogDetails = (
  body: unknown
): Map<string, CatalogDetails> => {
  const data = asRecord(body)?.data;
  const details = new Map<string, CatalogDetails>();
  if (!Array.isArray(data)) {
    return details;
  }

  for (const value of data) {
    const song = asRecord(value);
    const id = asString(song?.id);
    const attributes = asRecord(song?.attributes);
    if (!id || !attributes) {
      continue;
    }

    details.set(id, {
      album: asString(attributes.albumName),
      artist: asString(attributes.artistName),
      durationMs: positiveDuration(attributes.durationInMillis),
      isrc: normaliseIsrc(asString(attributes.isrc)),
      title: asString(attributes.name),
    });
  }

  return details;
};

const applyCatalogDetails = (
  tracks: readonly SourceTrack[],
  details: ReadonlyMap<string, CatalogDetails>
): SourceTrack[] =>
  tracks.map((track) => {
    if (track.isrc || !track.catalogId) {
      return track;
    }

    const extra = details.get(track.catalogId);
    if (!extra) {
      return track;
    }

    return {
      ...track,
      album: track.album ?? extra.album,
      durationMs: track.durationMs ?? extra.durationMs,
      isrc: extra.isrc,
    };
  });

const catalogIdsMissingIsrc = (tracks: readonly SourceTrack[]): string[] => {
  const ids = new Set<string>();
  for (const track of tracks) {
    if (!track.isrc && track.catalogId) {
      ids.add(track.catalogId);
    }
  }

  return [...ids];
};

const fetchCatalogBatch = async (
  developerToken: string,
  ids: readonly string[],
  index: number,
  details: Map<string, CatalogDetails>
): Promise<Map<string, CatalogDetails>> => {
  if (index >= ids.length) {
    return details;
  }

  const batch = ids.slice(index, index + CATALOG_ID_BATCH);
  const url = new URL(
    `https://api.music.apple.com/v1/catalog/${APPLE_MUSIC_STOREFRONT}/songs`
  );
  url.searchParams.set("ids", batch.join(","));
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${developerToken}` },
  });
  if (response.ok) {
    const parsed = parseCatalogDetails(await readResponseJson(response));
    for (const [id, detail] of parsed) {
      details.set(id, detail);
    }
  }

  return fetchCatalogBatch(
    developerToken,
    ids,
    index + CATALOG_ID_BATCH,
    details
  );
};

const fetchCatalogDetails = (
  developerToken: string,
  ids: readonly string[]
): Promise<Map<string, CatalogDetails>> =>
  fetchCatalogBatch(developerToken, ids, 0, new Map());

export interface ApplePlaylistRead {
  tracks: SourceTrack[];
  truncated: boolean;
}

interface ApplePageRead extends ApplePlaylistRead {
  rejected: boolean;
}

const readApplePages = async (
  url: string | null,
  headers: Record<string, string>,
  tracks: SourceTrack[],
  pages: number
): Promise<ApplePageRead> => {
  if (!url) {
    return { rejected: false, tracks, truncated: false };
  }

  if (pages >= APPLE_PLAYLIST_MAX_PAGES) {
    return { rejected: false, tracks, truncated: true };
  }

  const response = await fetch(url, { headers });
  if (response.status === 401 || response.status === 403) {
    return { rejected: true, tracks, truncated: false };
  }

  if (!response.ok) {
    throw serviceStatusError("Apple Music", response.status);
  }

  const page = parseApplePlaylistPage(await readResponseJson(response));
  tracks.push(...page.tracks);
  return readApplePages(
    page.next ? resolveAppleNext(page.next) : null,
    headers,
    tracks,
    pages + 1
  );
};

export interface AppleLibraryPlaylist {
  applePlaylistId: string;
  canEdit: boolean;
  name: string;
}

const libraryPlaylistFromItem = (
  value: unknown
): AppleLibraryPlaylist | null => {
  const item = asRecord(value);
  if (!item || item.type === "library-playlist-folders") {
    return null;
  }

  const applePlaylistId = asString(item.id);
  const attributes = asRecord(item.attributes);
  const name = asString(attributes?.name);
  if (!applePlaylistId || !name) {
    return null;
  }

  return {
    applePlaylistId,
    canEdit: attributes?.canEdit === true,
    name,
  };
};

export const parseAppleLibraryPlaylistPage = (
  body: unknown
): { next: string | null; playlists: AppleLibraryPlaylist[] } => {
  const record = asRecord(body);
  const data = record?.data;
  const playlists: AppleLibraryPlaylist[] = [];
  if (Array.isArray(data)) {
    for (const value of data) {
      const playlist = libraryPlaylistFromItem(value);
      if (playlist) {
        playlists.push(playlist);
      }
    }
  }

  return { next: asString(record?.next), playlists };
};

interface LibraryPageRead {
  playlists: AppleLibraryPlaylist[];
  rejected: boolean;
}

const readLibraryPages = async (
  url: string | null,
  headers: Record<string, string>,
  playlists: AppleLibraryPlaylist[],
  pages: number
): Promise<LibraryPageRead> => {
  if (!url) {
    return { playlists, rejected: false };
  }

  if (pages >= APPLE_PLAYLIST_MAX_PAGES) {
    return { playlists, rejected: false };
  }

  const response = await fetch(url, { headers });
  if (response.status === 401 || response.status === 403) {
    return { playlists, rejected: true };
  }

  if (!response.ok) {
    throw serviceStatusError("Apple Music", response.status);
  }

  const page = parseAppleLibraryPlaylistPage(await readResponseJson(response));
  playlists.push(...page.playlists);
  return readLibraryPages(
    page.next ? resolveAppleNext(page.next) : null,
    headers,
    playlists,
    pages + 1
  );
};

/**
 * Pages `GET /v1/me/library/playlists`. `null` means the user token was
 * missing or rejected (401 or 403). Folders are left out. Editorial playlists
 * saved to the library are included (`canEdit` may be false).
 */
export const listAppleLibraryPlaylists = async (
  developerToken: string,
  musicUserToken: string | null
): Promise<AppleLibraryPlaylist[] | null> => {
  const userToken = musicUserToken?.trim() ?? "";
  if (!userToken) {
    return null;
  }

  const read = await readLibraryPages(
    `https://api.music.apple.com/v1/me/library/playlists?limit=${APPLE_PLAYLIST_PAGE_SIZE}`,
    {
      Authorization: `Bearer ${developerToken}`,
      "Music-User-Token": userToken,
    },
    [],
    0
  );
  if (read.rejected) {
    return null;
  }

  return read.playlists;
};

/**
 * Library playlists (`p.…`) need a Music User Token. Catalogue playlists
 * (`pl.…`) use the developer token only. `null` means the user token was
 * missing or rejected.
 */
export const fetchApplePlaylistTracks = async (
  developerToken: string,
  musicUserToken: string | null,
  playlistId: string
): Promise<ApplePlaylistRead | null> => {
  const library = libraryPlaylist(playlistId);
  if (library && !musicUserToken) {
    return null;
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${developerToken}`,
  };
  if (library && musicUserToken) {
    headers["Music-User-Token"] = musicUserToken;
  }

  const read = await readApplePages(
    playlistTracksUrl(playlistId),
    headers,
    [],
    0
  );
  if (read.rejected) {
    return null;
  }

  const missing = catalogIdsMissingIsrc(read.tracks);
  if (missing.length === 0) {
    return { tracks: read.tracks, truncated: read.truncated };
  }

  const details = await fetchCatalogDetails(developerToken, missing);
  return {
    tracks: applyCatalogDetails(read.tracks, details),
    truncated: read.truncated,
  };
};
