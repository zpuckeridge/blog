import {
  BRISBANE_TIME_ZONE,
  calendarYearInBrisbane,
  isoDateInBrisbane,
} from "@/lib/format-in-brisbane";
import type { ListeningCatalogCache } from "@/lib/listening-catalog-cache";
import { catalogIdForPlay } from "@/lib/listening-enrich";
import type { ListenPlay } from "@/lib/listening-history";
import { listenPlayedAt } from "@/lib/listening-history";
import { listeningIdentity } from "@/lib/listening-recents";
import {
  isCountedGenreLabel,
  LISTENING_STATS_UNKNOWN_GENRE,
} from "@/lib/listening-stats";
import type {
  ListeningStatsMonth,
  ListeningStatsStore,
} from "@/lib/listening-stats";
import { addBrisbaneDays } from "@/lib/rhythms";
import { siteLocale } from "@/lib/site";

const hourFormatter = new Intl.DateTimeFormat(siteLocale, {
  hour: "numeric",
  hour12: true,
  timeZone: BRISBANE_TIME_ZONE,
});

const weekdayFormatter = new Intl.DateTimeFormat(siteLocale, {
  timeZone: BRISBANE_TIME_ZONE,
  weekday: "long",
});

export const listenYearKey = (milliseconds: number): string =>
  String(calendarYearInBrisbane(milliseconds));

export const filterPlaysByYear = (
  plays: readonly ListenPlay[],
  year: string
): ListenPlay[] =>
  plays.filter((play) => listenYearKey(listenPlayedAt(play)) === year);

export const monthKeysInYear = (
  store: ListeningStatsStore,
  year: string
): string[] =>
  Object.keys(store.months)
    .filter((key) => key.startsWith(`${year}-`))
    .toSorted();

export const sortedYearKeys = (
  store: ListeningStatsStore,
  now = Date.now()
): string[] => {
  const years = new Set<string>([String(calendarYearInBrisbane(now))]);
  for (const monthKey of Object.keys(store.months)) {
    const year = monthKey.slice(0, 4);
    if (/^\d{4}$/u.test(year)) {
      years.add(year);
    }
  }

  return [...years].toSorted((left, right) => right.localeCompare(left));
};

const isValidYearKey = (value: string): boolean => /^\d{4}$/u.test(value);

export const resolveListeningYear = (
  stats: ListeningStatsStore,
  requestedYear: string | null | undefined,
  now = Date.now()
): { initialYear: string; years: string[] } => {
  const years = sortedYearKeys(stats, now);
  const defaultYear = String(calendarYearInBrisbane(now));
  const initialYear =
    requestedYear && isValidYearKey(requestedYear)
      ? requestedYear
      : defaultYear;

  if (years.includes(initialYear)) {
    return { initialYear, years };
  }

  return {
    initialYear,
    years: [initialYear, ...years].toSorted((left, right) =>
      right.localeCompare(left)
    ),
  };
};

const isYearGenreLabel = (genre: string): boolean =>
  isCountedGenreLabel(genre) && genre !== LISTENING_STATS_UNKNOWN_GENRE;

const mergeGenreCounts = (
  months: ListeningStatsMonth[]
): Map<string, number> => {
  const merged = new Map<string, number>();
  for (const month of months) {
    for (const [genre, count] of Object.entries(month.genres)) {
      if (!isYearGenreLabel(genre)) {
        continue;
      }

      merged.set(genre, (merged.get(genre) ?? 0) + count);
    }
  }

  return merged;
};

export const earliestListenIsoDate = (
  plays: readonly ListenPlay[]
): string | null => {
  let earliest: number | null = null;

  for (const play of plays) {
    const playedAt = listenPlayedAt(play);
    if (earliest === null || playedAt < earliest) {
      earliest = playedAt;
    }
  }

  return earliest === null ? null : isoDateInBrisbane(earliest);
};

/** False when the calendar year starts before the first stored play. */
export const canShowNewArtistsForYear = (
  year: string,
  earliestIso: string | null
): boolean => {
  if (!earliestIso) {
    return false;
  }

  return `${year}-01-01` >= earliestIso;
};

/** Earliest play date when tracking began in the selected year; otherwise null. */
export const trackedSinceInYear = (
  year: string,
  earliestIso: string | null
): string | null => {
  if (!earliestIso || !earliestIso.startsWith(`${year}-`)) {
    return null;
  }

  return earliestIso;
};

export const yearSectionTitle = (year: string, now = Date.now()): string =>
  year === String(calendarYearInBrisbane(now)) ? "Year to date" : year;

export const formatStreakDays = (days: number): string =>
  days === 1 ? "1 day" : `${days.toLocaleString()} days`;

const brisbaneHour = (playedAt: number): number => {
  const parts = new Intl.DateTimeFormat("en-GB", {
    hour: "numeric",
    hour12: false,
    timeZone: BRISBANE_TIME_ZONE,
  }).formatToParts(new Date(playedAt));
  return Number(parts.find((part) => part.type === "hour")?.value ?? "0");
};

const brisbaneWeekday = (playedAt: number): string =>
  weekdayFormatter.format(new Date(playedAt));

const listeningDatesInYear = (plays: readonly ListenPlay[]): string[] => {
  const dates = new Set<string>();
  for (const play of plays) {
    dates.add(isoDateInBrisbane(listenPlayedAt(play)));
  }

  return [...dates].toSorted();
};

const longestStreakOnDates = (sortedDates: readonly string[]): number => {
  if (sortedDates.length === 0) {
    return 0;
  }

  let longest = 1;
  let run = 1;

  for (let index = 1; index < sortedDates.length; index += 1) {
    const previous = sortedDates[index - 1];
    const current = sortedDates[index];
    if (!previous || !current) {
      continue;
    }

    const expected = addBrisbaneDays(previous, 1);
    if (current === expected) {
      run += 1;
      longest = Math.max(longest, run);
    } else if (current !== previous) {
      run = 1;
    }
  }

  return longest;
};

const currentStreakOnDates = (
  sortedDates: readonly string[],
  todayIso: string,
  year: string
): number => {
  if (!todayIso.startsWith(year) || sortedDates.length === 0) {
    return 0;
  }

  const dates = new Set(sortedDates);
  let cursor: string | null = null;
  if (dates.has(todayIso)) {
    cursor = todayIso;
  } else if (dates.has(addBrisbaneDays(todayIso, -1))) {
    cursor = addBrisbaneDays(todayIso, -1);
  }

  if (!cursor) {
    return 0;
  }

  let streak = 0;
  while (cursor.startsWith(year) && dates.has(cursor)) {
    streak += 1;
    cursor = addBrisbaneDays(cursor, -1);
  }

  return streak;
};

export interface YearRepeatDayPeak {
  artist: string;
  count: number;
  date: string;
  track: string;
}

export interface YearListeningSummary {
  averageReleaseYear: number | null;
  busiestHourLabel: string | null;
  busiestWeekday: string | null;
  currentStreakDays: number | null;
  estimatedMinutes: number | null;
  estimatedMinutesCoveredPlays: number;
  genreCount: number;
  lateNightShare: number | null;
  longestStreakDays: number | null;
  newArtistCount: number | null;
  plays: number;
  repeatDayPeak: YearRepeatDayPeak | null;
  topDecadeLabel: string | null;
  topGenre: string | null;
  trackedSinceIso: string | null;
  uniqueAlbums: number;
  uniqueArtists: number;
  uniqueSongs: number;
}

const uniqueCountsFromPlays = (
  plays: readonly ListenPlay[]
): { uniqueAlbums: number; uniqueArtists: number; uniqueSongs: number } => {
  const songs = new Set<string>();
  const artists = new Set<string>();
  const albums = new Set<string>();

  for (const play of plays) {
    songs.add(listeningIdentity(play));
    artists.add(play.artist.trim().toLowerCase());
    const album = play.album?.trim();
    if (album) {
      albums.add(`${album.toLowerCase()}::${play.artist.toLowerCase()}`);
    }
  }

  return {
    uniqueAlbums: albums.size,
    uniqueArtists: artists.size,
    uniqueSongs: songs.size,
  };
};

const aggregateMonthsInYear = (
  store: ListeningStatsStore,
  year: string
): {
  months: ListeningStatsMonth[];
  uniqueAlbums: number;
  uniqueArtists: number;
  uniqueSongs: number;
  plays: number;
} => {
  const keys = monthKeysInYear(store, year);
  const months = keys.map((key) => store.months[key]).filter(Boolean);
  const trackKeys = new Set<string>();
  const artistKeys = new Set<string>();
  const albumKeys = new Set<string>();
  let plays = 0;

  for (const month of months) {
    if (!month) {
      continue;
    }

    plays += month.plays;
    for (const key of Object.keys(month.tracks)) {
      trackKeys.add(key);
    }
    for (const key of Object.keys(month.artists)) {
      artistKeys.add(key);
    }
    for (const key of Object.keys(month.albums)) {
      albumKeys.add(key);
    }
  }

  return {
    months: months.filter((month): month is ListeningStatsMonth =>
      Boolean(month)
    ),
    plays,
    uniqueAlbums: albumKeys.size,
    uniqueArtists: artistKeys.size,
    uniqueSongs: trackKeys.size,
  };
};

const newArtistsInYear = (
  allPlays: readonly ListenPlay[],
  year: string
): number => {
  const firstPlay = new Map<string, number>();

  for (const play of allPlays) {
    const key = play.artist.trim().toLowerCase();
    if (!key) {
      continue;
    }

    const playedAt = listenPlayedAt(play);
    const existing = firstPlay.get(key);
    if (existing === undefined || playedAt < existing) {
      firstPlay.set(key, playedAt);
    }
  }

  let count = 0;
  for (const playedAt of firstPlay.values()) {
    if (listenYearKey(playedAt) === year) {
      count += 1;
    }
  }

  return count;
};

const repeatPeakForYear = (
  plays: readonly ListenPlay[]
): YearRepeatDayPeak | null => {
  const counts = new Map<
    string,
    { artist: string; count: number; date: string; track: string }
  >();

  for (const play of plays) {
    const date = isoDateInBrisbane(listenPlayedAt(play));
    const key = `${date}::${listeningIdentity(play)}`;
    const existing = counts.get(key);
    if (existing) {
      existing.count += 1;
      continue;
    }

    counts.set(key, {
      artist: play.artist,
      count: 1,
      date,
      track: play.track,
    });
  }

  let best: YearRepeatDayPeak | null = null;
  for (const entry of counts.values()) {
    if (entry.count <= 1) {
      continue;
    }

    if (!best || entry.count > best.count) {
      best = entry;
    }
  }

  return best;
};

const busiestLabel = <T extends string>(tallies: Map<T, number>): T | null => {
  let best: T | null = null;
  let bestCount = 0;

  for (const [label, count] of tallies) {
    if (count > bestCount) {
      best = label;
      bestCount = count;
    }
  }

  return best;
};

const catalogMinutes = (
  plays: readonly ListenPlay[],
  cache: ListeningCatalogCache
): { minutes: number; covered: number } => {
  let totalMs = 0;
  let covered = 0;

  for (const play of plays) {
    const catalogId = catalogIdForPlay(play);
    if (!catalogId) {
      continue;
    }

    const durationMs = cache.songs[catalogId]?.durationMs;
    if (!durationMs) {
      continue;
    }

    totalMs += durationMs;
    covered += 1;
  }

  return { covered, minutes: Math.round(totalMs / 60_000) };
};

const releaseYearStats = (
  plays: readonly ListenPlay[],
  cache: ListeningCatalogCache
): { average: number | null; topDecade: string | null } => {
  const decades = new Map<string, number>();
  const years: number[] = [];

  for (const play of plays) {
    const catalogId = catalogIdForPlay(play);
    if (!catalogId) {
      continue;
    }

    const releaseYear = cache.songs[catalogId]?.releaseYear;
    if (!releaseYear) {
      continue;
    }

    years.push(releaseYear);
    const decadeStart = Math.floor(releaseYear / 10) * 10;
    const label = `${decadeStart}s`;
    decades.set(label, (decades.get(label) ?? 0) + 1);
  }

  if (years.length === 0) {
    return { average: null, topDecade: null };
  }

  const average = Math.round(
    years.reduce((sum, year) => sum + year, 0) / years.length
  );
  const topDecade = busiestLabel(decades);

  return { average, topDecade };
};

export const yearListeningSummary = (
  store: ListeningStatsStore,
  yearPlays: readonly ListenPlay[],
  allPlays: readonly ListenPlay[],
  catalog: ListeningCatalogCache,
  year: string,
  now = Date.now()
): YearListeningSummary => {
  const aggregated = aggregateMonthsInYear(store, year);
  const genreMap = mergeGenreCounts(aggregated.months);
  const genreRows = [...genreMap.entries()]
    .map(([genre, count]) => ({ count, genre }))
    .toSorted((left, right) => right.count - left.count);

  const dates = listeningDatesInYear(yearPlays);
  const weekdays = new Map<string, number>();
  const hours = new Map<string, number>();
  let lateNight = 0;

  for (const play of yearPlays) {
    const playedAt = listenPlayedAt(play);
    const weekday = brisbaneWeekday(playedAt);
    weekdays.set(weekday, (weekdays.get(weekday) ?? 0) + 1);

    const hour = brisbaneHour(playedAt);
    const hourLabel = hourFormatter.format(new Date(playedAt));
    hours.set(hourLabel, (hours.get(hourLabel) ?? 0) + 1);
    if (hour >= 0 && hour <= 3) {
      lateNight += 1;
    }
  }

  const { covered, minutes } = catalogMinutes(yearPlays, catalog);
  const release = releaseYearStats(yearPlays, catalog);
  const todayIso = isoDateInBrisbane(now);
  const earliestIso = earliestListenIsoDate(allPlays);
  const trackedSinceIso = trackedSinceInYear(year, earliestIso);
  const showNewArtists = canShowNewArtistsForYear(year, earliestIso);
  const plays = aggregated.plays > 0 ? aggregated.plays : yearPlays.length;
  const playUniques =
    aggregated.plays > 0
      ? {
          uniqueAlbums: aggregated.uniqueAlbums,
          uniqueArtists: aggregated.uniqueArtists,
          uniqueSongs: aggregated.uniqueSongs,
        }
      : uniqueCountsFromPlays(yearPlays);

  return {
    averageReleaseYear: release.average,
    busiestHourLabel: plays > 0 ? busiestLabel(hours) : null,
    busiestWeekday: plays > 0 ? busiestLabel(weekdays) : null,
    currentStreakDays:
      plays > 0 && year === String(calendarYearInBrisbane(now))
        ? currentStreakOnDates(dates, todayIso, year)
        : null,
    estimatedMinutes: covered > 0 ? minutes : null,
    estimatedMinutesCoveredPlays: covered,
    genreCount: genreRows.length,
    lateNightShare: plays > 0 ? lateNight / plays : null,
    longestStreakDays: plays > 0 ? longestStreakOnDates(dates) : null,
    newArtistCount:
      showNewArtists && allPlays.length > 0
        ? newArtistsInYear(allPlays, year)
        : null,
    plays,
    repeatDayPeak: repeatPeakForYear(yearPlays),
    topDecadeLabel: release.topDecade,
    topGenre: genreRows[0]?.genre ?? null,
    trackedSinceIso,
    uniqueAlbums: playUniques.uniqueAlbums,
    uniqueArtists: playUniques.uniqueArtists,
    uniqueSongs: playUniques.uniqueSongs,
  };
};

export const catalogIdsFromPlays = (plays: readonly ListenPlay[]): string[] => {
  const ids = new Set<string>();
  for (const play of plays) {
    const catalogId = catalogIdForPlay(play);
    if (catalogId) {
      ids.add(catalogId);
    }
  }

  return [...ids];
};

export const formatYearStatShare = (share: number): string =>
  `${Math.round(share * 100)}%`;

export const hasYearListeningData = (summary: YearListeningSummary): boolean =>
  summary.plays > 0;

/** Genre merge helper exposed for tests that mirror monthly genre rules. */
export const mergedGenresForYear = (
  store: ListeningStatsStore,
  year: string
): { count: number; genre: string }[] => {
  const { months } = aggregateMonthsInYear(store, year);
  const merged = mergeGenreCounts(months);
  return [...merged.entries()]
    .toSorted(([, left], [, right]) => right - left)
    .map(([genre, count]) => ({ count, genre }));
};
