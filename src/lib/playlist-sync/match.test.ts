import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  multisetDelta,
  pickMatch,
  sameTrackOrder,
} from "@/lib/playlist-sync/match";
import type { MatchCandidate } from "@/lib/playlist-sync/types";

const source = {
  artist: "Khruangbin",
  durationMs: 180_000,
  isrc: "USRC17607839",
  title: "Zionsville",
};

const candidate = (
  overrides: Partial<MatchCandidate> & Pick<MatchCandidate, "id" | "title">
): MatchCandidate => ({
  artist: "Khruangbin",
  durationMs: 180_000,
  isrc: null,
  officialAudio: false,
  ...overrides,
});

describe("pickMatch", () => {
  it("prefers the candidate whose ISRC matches", () => {
    const picked = pickMatch(
      source,
      [
        candidate({ id: "other", isrc: "USAAA0000000", title: "Zionsville" }),
        candidate({ id: "right", isrc: "usrc17607839", title: "Different" }),
      ],
      "isrc"
    );
    assert.equal(picked?.id, "right");
  });

  it("matches a remastered title when the artist and duration agree", () => {
    const picked = pickMatch(
      source,
      [
        candidate({
          artist: "Khruangbin, Someone",
          durationMs: 181_000,
          id: "close",
          title: "Zionsville (Remastered)",
        }),
      ],
      "fuzzy"
    );
    assert.equal(picked?.id, "close");
  });

  it("rejects a karaoke upload and a duration that is far off", () => {
    assert.equal(
      pickMatch(
        source,
        [candidate({ id: "karaoke", title: "Zionsville (Karaoke Version)" })],
        "fuzzy"
      ),
      null
    );
    assert.equal(
      pickMatch(
        source,
        [candidate({ durationMs: 240_000, id: "long", title: "Zionsville" })],
        "fuzzy"
      ),
      null
    );
  });

  it("requires a close duration when only the primary artist overlaps", () => {
    const loose = {
      ...source,
      artist: "Khruangbin & Leon Bridges",
    };
    assert.equal(
      pickMatch(
        loose,
        [
          candidate({
            artist: "Leon Bridges",
            durationMs: 180_000,
            id: "overlap",
            title: "Zionsville",
          }),
        ],
        "fuzzy"
      )?.id,
      "overlap"
    );
    assert.equal(
      pickMatch(
        loose,
        [
          candidate({
            artist: "Leon Bridges",
            durationMs: null,
            id: "undated",
            title: "Zionsville",
          }),
        ],
        "fuzzy"
      ),
      null
    );
  });
});

describe("playlist membership", () => {
  it("counts adds, removals, and identical order", () => {
    assert.deepEqual(multisetDelta(["a", "b", "b"], ["b", "c"]), {
      added: 1,
      removed: 2,
    });
    assert.equal(sameTrackOrder(["a", "b"], ["a", "b"]), true);
    assert.equal(sameTrackOrder(["a", "b"], ["b", "a"]), false);
  });
});
