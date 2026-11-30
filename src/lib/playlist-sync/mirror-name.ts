import { normaliseText } from "@/lib/playlist-sync/normalise";

/** Spotify and YouTube title for Apple's Favourite Songs playlist. */
export const APPLE_MUSIC_FAVOURITES_TITLE = "Apple Music Favourites";

/**
 * Ordinary library playlists use these kinds. They do not identify
 * Favourite Songs, so the name is checked instead.
 */
const GENERIC_PLAYLIST_KINDS = new Set([
  "editorial",
  "external",
  "library-playlist",
  "library-playlists",
  "playlist",
  "replay",
  "user",
]);

const FAVOURITE_SONGS_KINDS = new Set([
  "favorite-songs",
  "favorites",
  "favourite-songs",
  "favourites",
  "library-favorite-songs",
  "library-favourite-songs",
]);

const FAVOURITE_SONGS_NAMES = new Set(["favorite songs", "favourite songs"]);

const FAVOURITE_SONGS_ID_MARKERS = ["favorite-songs", "favourite-songs"];

export interface FavouriteSongsIdentity {
  applePlaylistId?: string;
  globalId?: string | null;
  kind?: string | null;
  name: string;
}

const kindMarksFavouriteSongs = (kind: string | null | undefined): boolean => {
  const value = kind?.trim().toLocaleLowerCase("en-AU") ?? "";
  if (!value || GENERIC_PLAYLIST_KINDS.has(value)) {
    return false;
  }

  if (FAVOURITE_SONGS_KINDS.has(value)) {
    return true;
  }

  return FAVOURITE_SONGS_NAMES.has(normaliseText(value));
};

const idMarksFavouriteSongs = (id: string | null | undefined): boolean => {
  const value = id?.trim().toLocaleLowerCase("en-AU") ?? "";
  if (!value) {
    return false;
  }

  return FAVOURITE_SONGS_ID_MARKERS.some((marker) => value.includes(marker));
};

/**
 * Apple's system Favourite Songs playlist. A distinctive kind or id wins
 * when Apple sends one. Otherwise the English names Favourite Songs and
 * Favorite Songs match. A per-account `p.…` id is not distinctive.
 */
export const isFavouriteSongsPlaylist = (
  playlist: FavouriteSongsIdentity
): boolean => {
  if (kindMarksFavouriteSongs(playlist.kind)) {
    return true;
  }

  if (
    idMarksFavouriteSongs(playlist.applePlaylistId) ||
    idMarksFavouriteSongs(playlist.globalId)
  ) {
    return true;
  }

  return FAVOURITE_SONGS_NAMES.has(normaliseText(playlist.name));
};

/** Title to use on Spotify and YouTube. Other playlists keep the Apple name. */
export const mirrorTitleForPlaylist = (
  playlist: FavouriteSongsIdentity
): string =>
  isFavouriteSongsPlaylist(playlist)
    ? APPLE_MUSIC_FAVOURITES_TITLE
    : playlist.name;

/**
 * Rename only the Favourite Songs mirror, and only when its current title
 * is something else. A missing title is left alone so a read failure cannot
 * create a second playlist.
 */
export const mirrorTitleNeedsRename = (
  desired: string,
  current: string | null
): boolean =>
  desired === APPLE_MUSIC_FAVOURITES_TITLE &&
  current !== null &&
  current !== desired;
