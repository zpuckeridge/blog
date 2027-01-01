import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { emptyListeningCatalogCache } from "@/lib/listening-catalog-cache";
import type { ListenPlay } from "@/lib/listening-history";
import {
  LISTENING_STATS_UNKNOWN_GENRE,
  rebuildListeningStats as buildStats,
} from "@/lib/listening-stats";
import {
  canShowNewArtistsForYear,
  earliestListenIsoDate,
  filterPlaysByYear,
  formatStreakDays,
  mergedGenresForYear,
  trackedSinceInYear,
  yearListeningSummary,
} from "@/lib/listening-year-stats";

const play = (
  track: string,
  artist: string,
  listenedAt: number,
  genres: string[] | null = null,
  overrides: Partial<Pick<ListenPlay, "album" | "catalogId" | "trackUrl">> = {}
): ListenPlay => ({
  album: overrides.album ?? "Album",
  artist,
  artistUrl: null,
  artworkUrl: null,
  catalogId: overrides.catalogId ?? null,
  genres,
  listenedAt,
  source: "lanyard",
  startedAt: listenedAt,
  track,
  trackUrl: overrides.trackUrl ?? "https://music.apple.com/au/song/1",
  ...overrides,
});

describe("listening year stats", () => {
  it("filters plays by Brisbane calendar year", () => {
    const plays = [
      play("A", "Artist", Date.parse("2026-06-01T10:00:00+10:00")),
      play("B", "Artist", Date.parse("2027-01-01T10:00:00+10:00")),
    ];

    assert.equal(filterPlaysByYear(plays, "2026").length, 1);
    assert.equal(filterPlaysByYear(plays, "2027").length, 1);
  });

  it("merges genre counts across months in one year", () => {
    const plays = [
      play("A", "Artist", Date.UTC(2026, 5, 1, 14, 0), ["Rock"]),
      play("B", "Artist", Date.UTC(2026, 6, 1, 14, 0), ["Rock", "Pop"]),
    ];
    const store = buildStats(plays);

    const genres = mergedGenresForYear(store, "2026");
    assert.deepEqual(genres, [
      { count: 2, genre: "Rock" },
      { count: 1, genre: "Pop" },
    ]);
  });

  it("computes streaks, peaks, and catalog estimates", () => {
    const catalog = emptyListeningCatalogCache();
    catalog.songs["101"] = { durationMs: 180_000, releaseYear: 2011 };
    catalog.songs["202"] = { durationMs: 240_000, releaseYear: 1999 };

    const day1 = Date.parse("2026-01-10T09:00:00+10:00");
    const day2 = Date.parse("2026-01-11T21:00:00+10:00");
    const day3 = Date.parse("2026-01-12T02:30:00+10:00");
    const repeat = Date.parse("2026-01-12T02:45:00+10:00");
    const older = Date.parse("2025-12-01T10:00:00+10:00");

    const plays = [
      play("Loop", "Repeat Artist", repeat, null, {
        catalogId: "202",
        trackUrl: "https://music.apple.com/au/song/202",
      }),
      play("Loop", "Repeat Artist", day3, null, {
        catalogId: "202",
        trackUrl: "https://music.apple.com/au/song/202",
      }),
      play("A", "New Artist", day2, ["Rock"], {
        catalogId: "101",
        trackUrl: "https://music.apple.com/au/song/101",
      }),
      play("B", "Old Artist", day1, ["Pop"], {
        catalogId: "101",
        trackUrl: "https://music.apple.com/au/song/101",
      }),
      play("B", "Old Artist", older, ["Pop"]),
    ];

    const store = buildStats(plays);
    const yearPlays = filterPlaysByYear(plays, "2026");
    const summary = yearListeningSummary(
      store,
      yearPlays,
      plays,
      catalog,
      "2026",
      Date.parse("2026-01-12T12:00:00+10:00")
    );

    assert.equal(summary.plays, 4);
    assert.equal(summary.longestStreakDays, 3);
    assert.equal(summary.currentStreakDays, 3);
    assert.equal(summary.newArtistCount, 2);
    assert.equal(summary.estimatedMinutes, 14);
    assert.equal(summary.averageReleaseYear, 2005);
    assert.equal(summary.topDecadeLabel, "1990s");
    assert.ok(summary.repeatDayPeak);
    assert.equal(summary.repeatDayPeak?.count, 2);
    assert.equal(summary.lateNightShare, 0.5);
    assert.equal(summary.trackedSinceIso, null);
  });

  it("drops Unknown from year genre totals", () => {
    const plays = [
      play("A", "Artist", Date.UTC(2026, 5, 1, 14, 0), ["Rock"]),
      play("B", "Artist", Date.UTC(2026, 5, 2, 14, 0), null),
    ];
    const store = buildStats(plays);
    const genres = mergedGenresForYear(store, "2026");

    assert.deepEqual(genres, [{ count: 1, genre: "Rock" }]);
    assert.equal(
      store.months["2026-06"]?.genres[LISTENING_STATS_UNKNOWN_GENRE],
      1
    );
  });

  it("hides new artists when the year starts before tracking", () => {
    const trackingStart = Date.parse("2026-10-29T10:00:00+10:00");
    const plays = [
      play("A", "Artist", trackingStart, ["Rock"]),
      play("B", "Other", trackingStart + 60_000, ["Pop"]),
    ];
    const store = buildStats(plays);
    const summary = yearListeningSummary(
      store,
      plays,
      plays,
      emptyListeningCatalogCache(),
      "2026",
      Date.parse("2026-12-01T10:00:00+10:00")
    );

    assert.equal(earliestListenIsoDate(plays), "2026-10-29");
    assert.equal(canShowNewArtistsForYear("2026", "2026-10-29"), false);
    assert.equal(trackedSinceInYear("2026", "2026-10-29"), "2026-10-29");
    assert.equal(summary.newArtistCount, null);
    assert.equal(summary.trackedSinceIso, "2026-10-29");
  });

  it("formats listening streaks in days", () => {
    assert.equal(formatStreakDays(1), "1 day");
    assert.equal(formatStreakDays(40), "40 days");
  });
});
