import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import {
  searchSpotifyTracks,
  spotifyFuzzyQuery,
  spotifyIsrcQuery,
} from "@/lib/playlist-sync/spotify-api";

const originalFetch = globalThis.fetch;

describe("Spotify search", () => {
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("builds ISRC and fuzzy queries and reads track ids", async () => {
    assert.equal(spotifyIsrcQuery("USRC17607839"), "isrc:USRC17607839");
    assert.equal(
      spotifyFuzzyQuery('Zions"ville', "Khruangbin"),
      'track:"Zionsville" artist:"Khruangbin"'
    );

    let requestUrl = "";
    globalThis.fetch = (input) => {
      requestUrl = String(input);
      return Promise.resolve(
        Response.json({
          tracks: {
            items: [
              {
                artists: [{ name: "Khruangbin" }],
                duration_ms: 180_000,
                external_ids: { isrc: "USRC17607839" },
                id: "spotify-1",
                name: "Zionsville",
              },
            ],
          },
        })
      );
    };

    const candidates = await searchSpotifyTracks(
      "access-token",
      "isrc:USRC17607839"
    );
    const url = new URL(requestUrl);
    assert.equal(candidates[0]?.id, "spotify-1");
    assert.equal(candidates[0]?.isrc, "USRC17607839");
    assert.equal(url.searchParams.get("market"), "AU");
    assert.equal(url.searchParams.get("limit"), "10");
  });
});
