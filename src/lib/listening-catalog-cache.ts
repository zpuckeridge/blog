import { APPLE_MUSIC_STOREFRONT } from "@/lib/apple-music-track";
import { CATALOG_ID_BATCH } from "@/lib/playlist-sync/limits";

/** Cached catalogue song fields for listening stats. */
export const LISTENING_CATALOG_CACHE_KV_KEY = "listening:catalog";

/** At most one Apple Music batch request per /music page load. */
export const LISTENING_CATALOG_FETCH_BUDGET = CATALOG_ID_BATCH;

export interface ListeningCatalogSong {
  durationMs: number | null;
  releaseYear: number | null;
}

export interface ListeningCatalogCache {
  songs: Record<string, ListeningCatalogSong>;
  version: 1;
}

export const emptyListeningCatalogCache = (): ListeningCatalogCache => ({
  songs: {},
  version: 1,
});

const positiveInt = (value: unknown): number | null => {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return null;
  }

  return Math.round(value);
};

const releaseYearFromDate = (value: unknown): number | null => {
  if (typeof value !== "string" || value.length < 4) {
    return null;
  }

  const year = Number(value.slice(0, 4));
  return Number.isInteger(year) && year >= 1900 && year <= 2100 ? year : null;
};

const parseSongEntry = (value: unknown): ListeningCatalogSong | null => {
  if (typeof value !== "object" || value === null) {
    return null;
  }

  const record = value as Record<string, unknown>;
  return {
    durationMs:
      record.durationMs === null
        ? null
        : (positiveInt(record.durationMs) ?? null),
    releaseYear:
      record.releaseYear === null
        ? null
        : (releaseYearFromDate(String(record.releaseYear)) ??
          positiveInt(record.releaseYear)),
  };
};

export const parseListeningCatalogCache = (
  raw: string | null
): ListeningCatalogCache => {
  if (!raw) {
    return emptyListeningCatalogCache();
  }

  try {
    const parsed = JSON.parse(raw) as unknown;
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      (parsed as ListeningCatalogCache).version !== 1
    ) {
      return emptyListeningCatalogCache();
    }

    const songs: Record<string, ListeningCatalogSong> = {};
    const rawSongs = (parsed as ListeningCatalogCache).songs;
    if (typeof rawSongs === "object" && rawSongs !== null) {
      for (const [id, entry] of Object.entries(rawSongs)) {
        const song = parseSongEntry(entry);
        if (song) {
          songs[id] = song;
        }
      }
    }

    return { songs, version: 1 };
  } catch {
    return emptyListeningCatalogCache();
  }
};

interface CatalogSongAttributes {
  durationInMillis?: number;
  releaseDate?: string;
}

interface CatalogBatchResponse {
  data?: { attributes?: CatalogSongAttributes; id?: string }[];
}

const songFromApi = (
  item: { attributes?: CatalogSongAttributes; id?: string } | undefined
): [string, ListeningCatalogSong] | null => {
  const id = item?.id?.trim();
  if (!id || !item) {
    return null;
  }

  const { attributes } = item;
  return [
    id,
    {
      durationMs: positiveInt(attributes?.durationInMillis) ?? null,
      releaseYear: releaseYearFromDate(attributes?.releaseDate),
    },
  ];
};

export const fetchCatalogSongsBatch = async (
  developerToken: string,
  catalogIds: readonly string[]
): Promise<Map<string, ListeningCatalogSong>> => {
  const details = new Map<string, ListeningCatalogSong>();
  if (catalogIds.length === 0) {
    return details;
  }

  const batch = catalogIds.slice(0, CATALOG_ID_BATCH);
  const url = new URL(
    `https://api.music.apple.com/v1/catalog/${APPLE_MUSIC_STOREFRONT}/songs`
  );
  url.searchParams.set("ids", batch.join(","));

  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${developerToken}` },
  });
  if (!response.ok) {
    return details;
  }

  const body = (await response.json()) as CatalogBatchResponse;
  for (const item of body.data ?? []) {
    if (!item) {
      continue;
    }

    const parsed = songFromApi(item);
    if (parsed) {
      details.set(parsed[0], parsed[1]);
    }
  }

  return details;
};

export const missingCatalogIds = (
  cache: ListeningCatalogCache,
  catalogIds: Iterable<string>
): string[] => {
  const missing = new Set<string>();
  for (const id of catalogIds) {
    const trimmed = id.trim();
    if (!trimmed || cache.songs[trimmed]) {
      continue;
    }

    missing.add(trimmed);
  }

  return [...missing];
};

export interface RefreshListeningCatalogResult {
  cache: ListeningCatalogCache;
  fetched: number;
  persisted: boolean;
}

/** Fetch up to {@link LISTENING_CATALOG_FETCH_BUDGET} missing ids and merge into cache. */
export const refreshListeningCatalogCache = async (
  cache: ListeningCatalogCache,
  catalogIds: readonly string[],
  developerToken: string | null,
  put?: (value: string) => Promise<void>
): Promise<RefreshListeningCatalogResult> => {
  const missing = missingCatalogIds(cache, catalogIds).slice(
    0,
    LISTENING_CATALOG_FETCH_BUDGET
  );

  if (missing.length === 0 || !developerToken) {
    return { cache, fetched: 0, persisted: false };
  }

  const fetched = await fetchCatalogSongsBatch(developerToken, missing);
  if (fetched.size === 0) {
    return { cache, fetched: 0, persisted: false };
  }

  const next: ListeningCatalogCache = {
    songs: { ...cache.songs },
    version: 1,
  };
  for (const [id, song] of fetched) {
    next.songs[id] = song;
  }

  if (put) {
    await put(JSON.stringify(next));
  }

  return {
    cache: next,
    fetched: fetched.size,
    persisted: Boolean(put),
  };
};
