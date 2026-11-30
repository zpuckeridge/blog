import type { AppleLibraryPlaylist } from "@/lib/playlist-sync/apple-playlist";
import { sha256Hex } from "@/lib/playlist-sync/http";
import { mirrorTitleForPlaylist } from "@/lib/playlist-sync/mirror-name";
import type { PlaylistSyncSource } from "@/lib/playlist-sync/types";

/** Lowercase hex length. Fits the playlist sync slug rule (1–64 characters). */
export const PLAYLIST_SLUG_HEX_LENGTH = 32;

const SLUG_MAX_LENGTH = 64;

/**
 * Stable lowercase slug for a library playlist. The same Apple id always
 * hashes to the same slug, so KV targets survive a rename.
 */
export const playlistSlugFromAppleId = async (
  applePlaylistId: string
): Promise<string> => {
  const hex = await sha256Hex(applePlaylistId.trim());
  return hex.slice(0, PLAYLIST_SLUG_HEX_LENGTH);
};

const slugFromHash = (hex: string, taken: Set<string>): string => {
  const slug = hex.slice(0, PLAYLIST_SLUG_HEX_LENGTH);
  const id = taken.has(slug) ? hex.slice(0, SLUG_MAX_LENGTH) : slug;
  taken.add(id);
  return id;
};

const excludedIds = (ids: readonly string[]): Set<string> => {
  const excluded = new Set<string>();
  for (const id of ids) {
    const trimmed = id.trim();
    if (trimmed) {
      excluded.add(trimmed);
    }
  }

  return excluded;
};

const uniqueListed = (
  listed: readonly AppleLibraryPlaylist[]
): AppleLibraryPlaylist[] => {
  const seen = new Set<string>();
  const playlists: AppleLibraryPlaylist[] = [];
  for (const playlist of listed) {
    if (seen.has(playlist.applePlaylistId)) {
      continue;
    }

    seen.add(playlist.applePlaylistId);
    playlists.push(playlist);
  }

  return playlists;
};

/**
 * Library playlists plus any hand-listed source Apple did not return.
 * Hand-listed sources win on the same Apple id. Exclusions apply only to
 * playlists that are not hand-listed. Order is the Apple id, so the cursor
 * stays put when names change. Discovered Favourite Songs uses the mirror
 * title Apple Music Favourites. Every other discovered playlist keeps its
 * Apple Music name.
 */
export const buildLibrarySources = async (
  listed: readonly AppleLibraryPlaylist[],
  configured: readonly PlaylistSyncSource[],
  excludeApplePlaylistIds: readonly string[]
): Promise<PlaylistSyncSource[]> => {
  const excluded = excludedIds(excludeApplePlaylistIds);
  const configuredByApple = new Map(
    configured.map((source) => [source.applePlaylistId, source])
  );
  const taken = new Set(configured.map((source) => source.id));
  const discovered = uniqueListed(listed);
  const pending = discovered.filter(
    (playlist) =>
      !configuredByApple.has(playlist.applePlaylistId) &&
      !excluded.has(playlist.applePlaylistId)
  );
  const hashes = await Promise.all(
    pending.map((playlist) => sha256Hex(playlist.applePlaylistId.trim()))
  );
  const generated = new Map<string, PlaylistSyncSource>();
  for (const [index, playlist] of pending.entries()) {
    generated.set(playlist.applePlaylistId, {
      applePlaylistId: playlist.applePlaylistId,
      id: slugFromHash(hashes[index] ?? "", taken),
      name: mirrorTitleForPlaylist(playlist),
    });
  }

  const sources: PlaylistSyncSource[] = [];
  const included = new Set<string>();
  for (const playlist of discovered) {
    const handListed = configuredByApple.get(playlist.applePlaylistId);
    if (handListed) {
      sources.push(handListed);
      included.add(playlist.applePlaylistId);
      continue;
    }

    const created = generated.get(playlist.applePlaylistId);
    if (created) {
      sources.push(created);
      included.add(playlist.applePlaylistId);
    }
  }

  for (const source of configured) {
    if (!included.has(source.applePlaylistId)) {
      sources.push(source);
      included.add(source.applePlaylistId);
    }
  }

  sources.sort((left, right) =>
    left.applePlaylistId.localeCompare(right.applePlaylistId, "en-AU")
  );
  return sources;
};

/**
 * Overlay the current hand list on a stored library snapshot. A configured
 * source with the same Apple id replaces the discovered row. A stored
 * Favourite Songs row is shown under its mirror title.
 */
export const mergeLibrarySources = (
  discovered: readonly PlaylistSyncSource[],
  configured: readonly PlaylistSyncSource[]
): PlaylistSyncSource[] => {
  const configuredByApple = new Map(
    configured.map((source) => [source.applePlaylistId, source])
  );
  const seen = new Set<string>();
  const merged: PlaylistSyncSource[] = [];
  for (const source of discovered) {
    const handListed = configuredByApple.get(source.applePlaylistId);
    const current = handListed ?? {
      ...source,
      name: mirrorTitleForPlaylist(source),
    };
    if (seen.has(current.applePlaylistId)) {
      continue;
    }

    seen.add(current.applePlaylistId);
    merged.push(current);
  }

  for (const source of configured) {
    if (!seen.has(source.applePlaylistId)) {
      merged.push(source);
      seen.add(source.applePlaylistId);
    }
  }

  return merged;
};

export const selectPlaylistBatch = (
  sources: readonly PlaylistSyncSource[],
  cursorId: string | null,
  batchSize: number
): { batch: PlaylistSyncSource[]; nextCursor: string | null } => {
  if (sources.length === 0 || batchSize <= 0) {
    return { batch: [], nextCursor: null };
  }

  const found = cursorId
    ? sources.findIndex((source) => source.id === cursorId)
    : -1;
  const start = found === -1 ? 0 : found;
  const batch = sources.slice(start, start + batchSize);

  const nextIndex = start + batch.length;
  if (nextIndex >= sources.length) {
    return { batch, nextCursor: sources[0]?.id ?? null };
  }

  return { batch, nextCursor: sources[nextIndex]?.id ?? null };
};

/** Source id the following playlist should start at, after this one finishes. */
export const cursorAfterPlaylist = (
  sources: readonly { id: string }[],
  index: number,
  batchNextCursor: string | null
): string | null => sources[index + 1]?.id ?? batchNextCursor;
