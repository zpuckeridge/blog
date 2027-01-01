import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  emptyListeningCatalogCache,
  missingCatalogIds,
  parseListeningCatalogCache,
} from "@/lib/listening-catalog-cache";

describe("listening catalog cache", () => {
  it("parses stored song durations and release years", () => {
    const cache = parseListeningCatalogCache(
      JSON.stringify({
        songs: {
          "1": { durationMs: 180_000, releaseYear: 2015 },
        },
        version: 1,
      })
    );

    assert.equal(cache.songs["1"]?.durationMs, 180_000);
    assert.equal(cache.songs["1"]?.releaseYear, 2015);
  });

  it("lists missing catalogue ids only", () => {
    const cache = emptyListeningCatalogCache();
    cache.songs["9"] = { durationMs: 1000, releaseYear: 2001 };

    assert.deepEqual(missingCatalogIds(cache, ["9", "10", "10", ""]), ["10"]);
  });
});
