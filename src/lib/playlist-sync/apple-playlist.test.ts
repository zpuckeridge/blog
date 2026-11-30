import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import {
  fetchApplePlaylistTracks,
  listAppleLibraryPlaylists,
  sourceTrackFromAppleSong,
} from "@/lib/playlist-sync/apple-playlist";
import { YOUTUBE_SEARCH_DAILY_LIMIT } from "@/lib/playlist-sync/limits";
import {
  quotaForDay,
  takeYoutubeSearch,
  youtubeQuotaDay,
} from "@/lib/playlist-sync/quota";
import {
  isoDurationToMs,
  youtubeMatchFields,
} from "@/lib/playlist-sync/youtube-duration";

const originalFetch = globalThis.fetch;

describe("Apple playlist parsing", () => {
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("reads ISRC from the catalogue relationship", () => {
    const track = sourceTrackFromAppleSong({
      attributes: {
        artistName: "Khruangbin",
        durationInMillis: 180_000,
        name: "Zionsville",
        playParams: { catalogId: "123" },
      },
      id: "i.library",
      relationships: {
        catalog: {
          data: [{ attributes: { isrc: "US-RC1-7607839" }, id: "123" }],
        },
      },
      type: "library-songs",
    });

    assert.equal(track?.isrc, "USRC17607839");
    assert.equal(track?.catalogId, "123");
    assert.equal(track?.durationMs, 180_000);
  });

  it("fills a missing ISRC from the catalogue songs endpoint", async () => {
    const urls: string[] = [];
    globalThis.fetch = (input) => {
      const url = String(input);
      urls.push(url);
      if (url.includes("/catalog/au/songs")) {
        return Promise.resolve(
          Response.json({
            data: [
              {
                attributes: {
                  artistName: "Khruangbin",
                  durationInMillis: 180_000,
                  isrc: "USRC17607839",
                  name: "Zionsville",
                },
                id: "123",
                type: "songs",
              },
            ],
          })
        );
      }

      return Promise.resolve(
        Response.json({
          data: [
            {
              attributes: {
                artistName: "Khruangbin",
                durationInMillis: 180_000,
                name: "Zionsville",
                playParams: { catalogId: "123" },
              },
              id: "i.library",
              type: "library-songs",
            },
          ],
        })
      );
    };

    const read = await fetchApplePlaylistTracks(
      "dev-token",
      "user-token",
      "p.one"
    );
    assert.equal(read?.tracks[0]?.isrc, "USRC17607839");
    assert.equal(
      urls.some((url) => url.includes("/me/library/playlists/")),
      true
    );
    assert.equal(
      urls.some((url) => url.includes("/catalog/au/songs")),
      true
    );
  });

  it("pages the library and keeps editorial playlists", async () => {
    const urls: string[] = [];
    globalThis.fetch = (input, init) => {
      const url = String(input);
      urls.push(url);
      const headers = new Headers(init?.headers);
      assert.equal(headers.get("Authorization"), "Bearer dev-token");
      assert.equal(headers.get("Music-User-Token"), "user-token");
      if (url.includes("offset=100")) {
        return Promise.resolve(
          Response.json({
            data: [
              {
                attributes: { canEdit: false, name: "New Music Daily" },
                id: "p.editorial",
                type: "library-playlists",
              },
            ],
          })
        );
      }

      return Promise.resolve(
        Response.json({
          data: [
            {
              attributes: { canEdit: true, name: "Late night" },
              id: "p.one",
              type: "library-playlists",
            },
            {
              attributes: { name: "Folders" },
              id: "f.1",
              type: "library-playlist-folders",
            },
          ],
          next: "/v1/me/library/playlists?offset=100",
        })
      );
    };

    const listed = await listAppleLibraryPlaylists("dev-token", "user-token");
    assert.deepEqual(listed, [
      { applePlaylistId: "p.one", canEdit: true, name: "Late night" },
      {
        applePlaylistId: "p.editorial",
        canEdit: false,
        name: "New Music Daily",
      },
    ]);
    assert.match(urls[0] ?? "", /\/v1\/me\/library\/playlists\?limit=100$/u);
    assert.match(urls[1] ?? "", /offset=100/u);
  });

  it("returns null when Apple rejects the user token", async () => {
    globalThis.fetch = () =>
      Promise.resolve(new Response(null, { status: 401 }));
    assert.equal(
      await listAppleLibraryPlaylists("dev-token", "user-token"),
      null
    );

    globalThis.fetch = () =>
      Promise.resolve(new Response(null, { status: 403 }));
    assert.equal(
      await listAppleLibraryPlaylists("dev-token", "user-token"),
      null
    );
  });

  it("does not call Apple when the user token is missing", async () => {
    globalThis.fetch = () => {
      throw new Error("Apple should not be called");
    };
    assert.equal(await listAppleLibraryPlaylists("dev-token", null), null);
    assert.equal(await listAppleLibraryPlaylists("dev-token", "  "), null);
  });
});

describe("YouTube helpers", () => {
  it("parses ISO durations and topic-channel titles", () => {
    assert.equal(isoDurationToMs("PT3M2S"), 182_000);
    assert.equal(isoDurationToMs("PT1H"), 3_600_000);
    assert.equal(isoDurationToMs("nope"), null);
    assert.deepEqual(youtubeMatchFields("Zionsville", "Khruangbin - Topic"), {
      artist: "Khruangbin",
      title: "Zionsville",
    });
    assert.deepEqual(
      youtubeMatchFields(
        "Khruangbin - Zionsville (Official Video)",
        "Khruangbin"
      ),
      { artist: "Khruangbin", title: "Zionsville (Official Video)" }
    );
  });
});

describe("YouTube quota budget", () => {
  it("resets on a new Pacific day and stops at the search cap", () => {
    const day = youtubeQuotaDay(Date.parse("2026-11-29T07:30:00Z"));
    assert.equal(day, "2026-11-28");
    const reset = quotaForDay(
      { day: "2026-01-01", searches: 10, writeUnits: 50 },
      day
    );
    assert.equal(reset.searches, 0);

    let quota = { day, searches: YOUTUBE_SEARCH_DAILY_LIMIT, writeUnits: 0 };
    const blocked = takeYoutubeSearch(quota, day);
    assert.equal(blocked.allowed, false);
    quota = { day, searches: 0, writeUnits: 0 };
    const allowed = takeYoutubeSearch(quota, day);
    assert.equal(allowed.allowed, true);
    assert.equal(allowed.quota.searches, 1);
  });
});
