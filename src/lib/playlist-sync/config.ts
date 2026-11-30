import type { PlaylistSyncSource } from "@/lib/playlist-sync/types";

export const MIRROR_DESCRIPTION =
  "Private one-way copy of an Apple Music playlist. Synced from zacchary.me. Apple Music is the source of truth.";

export type PlaylistSyncMode = "all-library" | "configured";

/**
 * `all-library` mirrors every playlist in the Apple Music library.
 * `configured` mirrors only `playlistSyncSources`.
 */
export const playlistSyncMode: PlaylistSyncMode = "all-library";

/**
 * Apple playlist ids skipped by `all-library`. A hand-listed source with the
 * same id is still mirrored.
 */
export const excludeApplePlaylistIds: readonly string[] = [];

/**
 * Hand-listed Apple Music playlists. Apple Music stays the source of truth.
 * Leave `spotifyPlaylistId` or `youtubePlaylistId` unset to create a private
 * playlist on the first sync that has at least one matched track. Created ids
 * are stored in KV and reused.
 *
 * In `all-library` mode these take precedence: the same Apple id keeps this
 * slug, name, and any target ids. In `configured` mode an empty list syncs
 * nothing.
 *
 * Library playlist ids start with `p.` and need the Music User Token already
 * used by the listening poll. Catalogue playlist ids start with `pl.`.
 */
export const playlistSyncSources: readonly PlaylistSyncSource[] = [];

const SOURCE_ID_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/u;

const problemForSource = (source: PlaylistSyncSource): string | null => {
  if (!SOURCE_ID_PATTERN.test(source.id)) {
    return `Playlist sync id "${source.id}" must be a lowercase slug.`;
  }

  if (!source.name.trim()) {
    return `Playlist sync "${source.id}" needs a name.`;
  }

  if (!source.applePlaylistId.trim()) {
    return `Playlist sync "${source.id}" needs an Apple Music playlist id.`;
  }

  return null;
};

export const readPlaylistSyncSources = (): {
  invalid: string[];
  sources: PlaylistSyncSource[];
} => {
  const sources: PlaylistSyncSource[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();

  for (const source of playlistSyncSources) {
    const problem = problemForSource(source);
    if (problem) {
      invalid.push(problem);
      continue;
    }

    if (seen.has(source.id)) {
      invalid.push(`Playlist sync id "${source.id}" is listed more than once.`);
      continue;
    }

    seen.add(source.id);
    sources.push(source);
  }

  return { invalid, sources };
};
