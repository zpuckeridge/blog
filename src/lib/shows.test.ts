import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { Movie } from "@/interfaces/content-item";

import { isShowTitle, partitionWatched } from "./shows.ts";

const watched = (title: string): Movie => ({
  date_created: new Date("2026-01-01T00:00:00.000Z"),
  date_updated: new Date("2026-01-01T00:00:00.000Z"),
  id: title.length,
  image: "",
  rating: 1,
  setting: "Home",
  status: "published",
  title,
  with: [],
});

describe("isShowTitle", () => {
  it("treats a named season as a show and leaves films alone", () => {
    assert.equal(isShowTitle("SILO Season 2"), true);
    assert.equal(isShowTitle(" SILO Season 1"), true);
    assert.equal(isShowTitle("12 12 12 Season 1"), true);
    assert.equal(isShowTitle("Nocturne Season 1"), true);
    assert.equal(isShowTitle("Dead Poets Society"), false);
    assert.equal(isShowTitle("Season of the Witch"), false);
    assert.equal(isShowTitle("Thunderbolts"), false);
  });

  it("includes series that were logged without a season number", () => {
    assert.equal(isShowTitle("Alien: Earth"), true);
    assert.equal(isShowTitle("The Last Frontier"), true);
  });
});

describe("partitionWatched", () => {
  it("keeps list order inside each side", () => {
    const { movies, shows } = partitionWatched([
      watched("Dead Poets Society"),
      watched("12 12 12 Season 1"),
      watched("The Last Frontier"),
      watched("A Goofy Movie"),
    ]);

    assert.deepEqual(
      movies.map((item) => item.title),
      ["Dead Poets Society", "A Goofy Movie"]
    );
    assert.deepEqual(
      shows.map((item) => item.title),
      ["12 12 12 Season 1", "The Last Frontier"]
    );
  });
});
