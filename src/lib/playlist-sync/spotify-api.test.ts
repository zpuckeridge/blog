import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import { isSyncBudgetError } from "@/lib/playlist-sync/budget";
import {
  readSpotifyTrackIds,
  searchSpotifyTracks,
  spotifyFuzzyQuery,
  spotifyIsrcQuery,
  spotifyRetryDelayMs,
  writeSpotifyTrackIds,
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

describe("Spotify writes", () => {
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("honours Retry-After and otherwise doubles the wait", () => {
    assert.equal(spotifyRetryDelayMs(null, 0, 1000), 500);
    assert.equal(spotifyRetryDelayMs(null, 1, 1000), 1000);
    assert.equal(spotifyRetryDelayMs("3", 0, 1000), 3000);
    assert.equal(
      spotifyRetryDelayMs(
        "Wed, 21 Oct 2015 07:28:00 GMT",
        0,
        Date.parse("Wed, 21 Oct 2015 07:27:58 GMT")
      ),
      2000
    );
  });

  it("retries a 502 and then writes the chunk", async () => {
    const pauses: number[] = [];
    let calls = 0;
    globalThis.fetch = () => {
      calls += 1;
      if (calls < 3) {
        return Promise.resolve(new Response("unavailable", { status: 502 }));
      }

      return Promise.resolve(Response.json({ snapshot_id: "snap" }));
    };

    await writeSpotifyTrackIds("token", "playlist", ["a"], undefined, {
      pause: (ms) => {
        pauses.push(ms);
        return Promise.resolve();
      },
    });
    assert.deepEqual(pauses, [500, 1000]);
    assert.equal(calls, 3);
  });

  it("stops when Retry-After would run past the time budget", async () => {
    const now = 1_000_000;
    globalThis.fetch = () =>
      Promise.resolve(
        new Response("slow", { status: 429, headers: { "Retry-After": "30" } })
      );
    await assert.rejects(
      () =>
        writeSpotifyTrackIds("token", "playlist", ["a"], undefined, {
          clock: () => now,
          deadlineMs: now + 1000,
          pause: () => Promise.reject(new Error("should not wait")),
        }),
      (error: unknown) => isSyncBudgetError(error)
    );
  });

  it("writes at most 100 tracks and appends from the saved index", async () => {
    const writes: { count: number; method: string }[] = [];
    globalThis.fetch = (_input, init) => {
      const body = JSON.parse(String(init?.body)) as { uris: string[] };
      writes.push({ count: body.uris.length, method: init?.method ?? "" });
      return Promise.resolve(Response.json({ snapshot_id: "snap" }));
    };

    const ids = Array.from(
      { length: 150 },
      (_unused, index) => `track-${index}`
    );
    const written: number[] = [];
    await writeSpotifyTrackIds("token", "playlist", ids, undefined, {
      onProgress: (count) => {
        written.push(count);
        return Promise.resolve();
      },
    });
    assert.deepEqual(writes, [
      { count: 100, method: "PUT" },
      { count: 50, method: "POST" },
    ]);
    assert.deepEqual(written, [100, 150]);

    writes.length = 0;
    await writeSpotifyTrackIds("token", "playlist", ids, undefined, {
      startIndex: 100,
    });
    assert.deepEqual(writes, [{ count: 50, method: "POST" }]);
  });

  it("retries a 503 while reading playlist items", async () => {
    let calls = 0;
    globalThis.fetch = () => {
      calls += 1;
      if (calls === 1) {
        return Promise.resolve(new Response("unavailable", { status: 503 }));
      }

      return Promise.resolve(
        Response.json({
          items: [{ item: { id: "track-1", type: "track" } }],
        })
      );
    };

    const ids = await readSpotifyTrackIds("token", "playlist", {
      pause: () => Promise.resolve(),
    });
    assert.deepEqual(ids, ["track-1"]);
    assert.equal(calls, 2);
  });

  it("gives up after a few 502 responses", async () => {
    let calls = 0;
    globalThis.fetch = () => {
      calls += 1;
      return Promise.resolve(new Response("unavailable", { status: 502 }));
    };
    await assert.rejects(
      () =>
        writeSpotifyTrackIds("token", "playlist", ["a"], undefined, {
          pause: () => Promise.resolve(),
        }),
      /Spotify returned 502/u
    );
    assert.equal(calls, 4);
  });
});
