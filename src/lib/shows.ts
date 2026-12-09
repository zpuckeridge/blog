import type { Movie } from "@/interfaces/content-item";

/** Season logs, for example "SILO Season 2". */
const SEASON_IN_TITLE = /\bseason\s+\d+\b/iu;

/**
 * Series entered as one title, with no season number in the name.
 * The Directus movies collection has no type field.
 */
const SERIES_WITHOUT_A_SEASON = new Set(["alien: earth", "the last frontier"]);

export const isShowTitle = (title: string): boolean => {
  const normalised = title.trim().toLowerCase();
  return (
    SEASON_IN_TITLE.test(normalised) || SERIES_WITHOUT_A_SEASON.has(normalised)
  );
};

export const partitionWatched = (
  items: readonly Movie[]
): { movies: Movie[]; shows: Movie[] } => {
  const movies: Movie[] = [];
  const shows: Movie[] = [];

  for (const item of items) {
    if (isShowTitle(item.title)) {
      shows.push(item);
    } else {
      movies.push(item);
    }
  }

  return { movies, shows };
};
