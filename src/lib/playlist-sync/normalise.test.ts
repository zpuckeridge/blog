import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  normaliseArtist,
  normaliseIsrc,
  normaliseTitle,
  primaryArtist,
  titleLooksUnwanted,
} from "@/lib/playlist-sync/normalise";

describe("playlist sync normalisation", () => {
  it("strips featuring credits, remasters, and accents", () => {
    assert.equal(normaliseTitle("Café (feat. Guest) [2011 Remaster]"), "cafe");
    assert.equal(normaliseTitle("Song - Remastered 2015"), "song");
    assert.equal(normaliseTitle("Song (Official Audio)"), "song");
  });

  it("drops a leading The from artists and keeps the primary name", () => {
    assert.equal(normaliseArtist("The Beatles"), "beatles");
    assert.equal(primaryArtist("Daft Punk, Pharrell Williams"), "daft punk");
    assert.equal(primaryArtist("Khruangbin & Leon Bridges"), "khruangbin");
  });

  it("accepts a compact ISRC and rejects prose", () => {
    assert.equal(normaliseIsrc("us-rc1-7607839"), "USRC17607839");
    assert.equal(normaliseIsrc("not an isrc"), null);
  });

  it("flags tribute titles that the source does not use", () => {
    assert.equal(titleLooksUnwanted("Song", "Song (Karaoke Version)"), true);
    assert.equal(titleLooksUnwanted("Song (Cover)", "Song (Cover)"), false);
  });
});
