import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import {
  fetchApplePlaylistTracks,
  listAppleLibraryPlaylists,
  parseAppleLibraryPlaylistPage,
  sourceTrackFromAppleSong,
} from "@/lib/playlist-sync/apple-playlist";
import {
  CATALOG_ID_BATCH,
  YOUTUBE_SEARCH_DAILY_LIMIT,
} from "@/lib/playlist-sync/limits";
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

const librarySong = (
  id: string,
  name: string
): {
  attributes: {
    artistName: string;
    durationInMillis: number;
    isrc: string;
    name: string;
  };
  id: string;
  type: string;
} => ({
  attributes: {
    artistName: "Artist",
    durationInMillis: 180_000,
    isrc: "USRC17607839",
    name,
  },
  id,
  type: "library-songs",
});

const readWithNext = async (
  next: string
): Promise<{
  read: Awaited<ReturnType<typeof fetchApplePlaylistTracks>>;
  urls: string[];
}> => {
  const urls: string[] = [];
  globalThis.fetch = (input) => {
    const url = String(input);
    urls.push(url);
    const followed = urls.length > 1;
    return Promise.resolve(
      Response.json({
        data: [
          librarySong(followed ? "i.2" : "i.1", followed ? "Next" : "Song"),
        ],
        next: followed ? undefined : next,
      })
    );
  };
  const read = await fetchApplePlaylistTracks(
    "dev-token",
    "user-token",
    "p.one"
  );
  return { read, urls };
};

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

  it("loads a library song that the playlist page did not expand", async () => {
    globalThis.fetch = (input) => {
      const url = String(input);
      if (url.includes("/me/library/songs?")) {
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
                id: "i.library",
                type: "library-songs",
              },
            ],
          })
        );
      }

      return Promise.resolve(
        Response.json({
          data: [
            {
              href: "/v1/me/library/songs/i.library",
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
    assert.equal(read?.tracks[0]?.title, "Zionsville");
    assert.equal(read?.tracks[0]?.artist, "Khruangbin");
    assert.equal(read?.tracks[0]?.isrc, "USRC17607839");
  });

  it("reads tracks from the playlist when the tracks endpoint is empty", async () => {
    const urls: string[] = [];
    globalThis.fetch = (input) => {
      const url = String(input);
      urls.push(url);
      if (url.includes("/tracks")) {
        return Promise.resolve(Response.json({ data: [] }));
      }

      if (url.includes("include=tracks")) {
        return Promise.resolve(
          Response.json({
            data: [
              {
                id: "p.fav",
                relationships: {
                  tracks: {
                    data: [
                      {
                        attributes: {
                          artistName: "Khruangbin",
                          durationInMillis: 180_000,
                          isrc: "USRC17607839",
                          name: "Zionsville",
                        },
                        id: "i.library",
                        type: "library-songs",
                      },
                    ],
                  },
                },
                type: "library-playlists",
              },
            ],
          })
        );
      }

      return Promise.resolve(Response.json({ data: [] }));
    };

    const read = await fetchApplePlaylistTracks(
      "dev-token",
      "user-token",
      "p.fav"
    );
    assert.equal(read?.tracks.length, 1);
    assert.equal(read?.tracks[0]?.title, "Zionsville");
    assert.equal(
      urls.some((url) => url.includes("include=tracks")),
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
      {
        applePlaylistId: "p.one",
        canEdit: true,
        globalId: null,
        kind: null,
        name: "Late night",
      },
      {
        applePlaylistId: "p.editorial",
        canEdit: false,
        globalId: null,
        kind: null,
        name: "New Music Daily",
      },
    ]);
    assert.match(urls[0] ?? "", /\/v1\/me\/library\/playlists\?limit=100$/u);
    assert.match(urls[1] ?? "", /offset=100/u);
  });

  it("keeps a playlist kind and global id", () => {
    const page = parseAppleLibraryPlaylistPage({
      data: [
        {
          attributes: {
            canEdit: false,
            name: "Favourite Songs",
            playParams: {
              globalId: "pl.favourite-songs",
              id: "p.fav",
              kind: "playlist",
            },
          },
          id: "p.fav",
          type: "library-playlists",
        },
        {
          attributes: {
            canEdit: false,
            kind: "favorite-songs",
            name: "Loved",
            playParams: { kind: "playlist" },
          },
          id: "p.loved",
          type: "library-playlists",
        },
      ],
    });

    assert.equal(page.playlists[0]?.kind, "playlist");
    assert.equal(page.playlists[0]?.globalId, "pl.favourite-songs");
    assert.equal(page.playlists[1]?.kind, "favorite-songs");
    assert.equal(page.playlists[1]?.globalId, null);
  });

  it("reads past the old 2,000 track cap", async () => {
    let pages = 0;
    globalThis.fetch = () => {
      pages += 1;
      const body: { data: unknown[]; next?: string } = {
        data: [
          {
            attributes: {
              artistName: "Artist",
              durationInMillis: 180_000,
              isrc: "USRC17607839",
              name: `Song ${pages}`,
            },
            id: `i.${pages}`,
            type: "library-songs",
          },
        ],
      };
      if (pages < 21) {
        body.next = `/v1/me/library/playlists/p.one/tracks?offset=${pages * 100}`;
      }

      return Promise.resolve(Response.json(body));
    };

    const read = await fetchApplePlaylistTracks(
      "dev-token",
      "user-token",
      "p.one"
    );
    assert.equal(read?.tracks.length, 21);
    assert.equal(read?.truncated, false);
    assert.equal(read?.complete, true);
    assert.equal(pages, 21);
  });

  it("returns the next page when the run must pause", async () => {
    let pages = 0;
    globalThis.fetch = (input) => {
      const url = String(input);
      pages += 1;
      const offset = url.includes("offset=100") ? 100 : 0;
      return Promise.resolve(
        Response.json({
          data: [
            {
              attributes: {
                artistName: "Artist",
                durationInMillis: 180_000,
                isrc: "USRC17607839",
                name: `Song ${offset}`,
              },
              id: `i.${offset}`,
              type: "library-songs",
            },
          ],
          next:
            offset === 0
              ? "/v1/me/library/playlists/p.one/tracks?offset=100"
              : undefined,
        })
      );
    };

    let checks = 0;
    const paused = await fetchApplePlaylistTracks(
      "dev-token",
      "user-token",
      "p.one",
      {
        continueRun: () => {
          checks += 1;
          return Promise.resolve(checks < 2);
        },
      }
    );
    assert.equal(paused?.complete, false);
    assert.equal(paused?.tracks.length, 1);
    assert.match(paused?.next ?? "", /offset=100/u);

    const rest = await fetchApplePlaylistTracks(
      "dev-token",
      "user-token",
      "p.one",
      {
        continueRun: () => Promise.resolve(true),
        resumeUrl: paused?.next,
        tracks: paused?.tracks,
      }
    );
    assert.equal(rest?.complete, true);
    assert.deepEqual(
      rest?.tracks.map((track) => track.appleId),
      ["i.0", "i.100"]
    );
    assert.equal(pages, 2);
  });

  it("does not follow a next link that leaves api.music.apple.com", async () => {
    const outside = await readWithNext("https://evil.example/x");
    assert.equal(outside.urls.length, 1);
    assert.equal(outside.read?.complete, true);
    assert.deepEqual(
      outside.read?.tracks.map((track) => track.appleId),
      ["i.1"]
    );

    const prefixed = await readWithNext("@evil.example");
    assert.equal(prefixed.urls.length, 1);
    assert.equal(
      prefixed.urls.some((url) => url.includes("evil.example")),
      false
    );

    const protocolRelative = await readWithNext("//evil.example/x");
    assert.equal(protocolRelative.urls.length, 1);

    const embedded = await readWithNext(
      "https://api.music.apple.com%2f@evil.example/x"
    );
    assert.equal(embedded.urls.length, 1);
    assert.equal(
      embedded.urls.some((url) => url.includes("evil.example")),
      false
    );

    const insecure = await readWithNext(
      "http://api.music.apple.com/v1/me/library/playlists/p.one/tracks?offset=2"
    );
    assert.equal(insecure.urls.length, 1);

    const userInfo = await readWithNext("/v1/me/library/playlists?user=@evil");
    assert.equal(userInfo.urls.length, 1);

    const backslash = await readWithNext("/\\evil.example");
    assert.equal(backslash.urls.length, 1);

    const customPort = await readWithNext(
      "https://api.music.apple.com:8443/v1/me/library/playlists/p.one/tracks?offset=2"
    );
    assert.equal(customPort.urls.length, 1);
    assert.equal(
      customPort.urls.some((url) => url.includes(":8443")),
      false
    );
  });

  it("follows a relative path and an absolute Apple next link", async () => {
    const relative = await readWithNext(
      "/v1/me/library/playlists/p.one/tracks?offset=100"
    );
    assert.equal(relative.urls.length, 2);
    assert.equal(
      relative.urls[1]?.startsWith("https://api.music.apple.com/"),
      true
    );
    assert.equal(relative.read?.complete, true);
    assert.deepEqual(
      relative.read?.tracks.map((track) => track.appleId),
      ["i.1", "i.2"]
    );

    const absolute = await readWithNext(
      "https://api.music.apple.com/v1/me/library/playlists/p.one/tracks?offset=100"
    );
    assert.equal(absolute.urls.length, 2);
    assert.equal(
      absolute.urls[1]?.startsWith("https://api.music.apple.com/"),
      true
    );
    assert.deepEqual(
      absolute.read?.tracks.map((track) => track.appleId),
      ["i.1", "i.2"]
    );
  });

  it("does not resume from a URL outside api.music.apple.com", async () => {
    const kept = {
      album: null,
      appleId: "i.kept",
      artist: "Artist",
      catalogId: null,
      durationMs: 180_000,
      isrc: "USRC17607839",
      title: "Kept",
    };
    const urls: string[] = [];
    globalThis.fetch = (input) => {
      urls.push(String(input));
      return Promise.resolve(Response.json({ data: [] }));
    };

    const blocked = await fetchApplePlaylistTracks(
      "dev-token",
      "user-token",
      "p.one",
      { resumeUrl: "https://evil.example/x", tracks: [kept] }
    );
    assert.notEqual(blocked, null);
    assert.equal(blocked?.complete, true);
    assert.equal(blocked?.next, null);
    assert.deepEqual(
      blocked?.tracks.map((track) => track.appleId),
      ["i.kept"]
    );
    assert.equal(urls.length, 0);

    const prefixed = await fetchApplePlaylistTracks(
      "dev-token",
      "user-token",
      "p.one",
      { resumeUrl: "@evil.example", tracks: [kept] }
    );
    assert.equal(prefixed?.complete, true);
    assert.equal(urls.length, 0);

    const customPort = await fetchApplePlaylistTracks(
      "dev-token",
      "user-token",
      "p.one",
      {
        resumeUrl: "https://api.music.apple.com:8443/v1/x",
        tracks: [kept],
      }
    );
    assert.equal(customPort?.complete, true);
    assert.equal(customPort?.next, null);
    assert.equal(urls.length, 0);

    const resumed = await fetchApplePlaylistTracks(
      "dev-token",
      "user-token",
      "p.one",
      {
        resumeUrl:
          "https://api.music.apple.com/v1/me/library/playlists/p.one/tracks?offset=100",
        tracks: [kept],
      }
    );
    assert.equal(resumed?.complete, true);
    assert.equal(
      urls.some((url) => url.includes("offset=100")),
      true
    );
    assert.equal(
      urls.every((url) => url.startsWith("https://api.music.apple.com/")),
      true
    );
  });

  it("rejects the playlist when song hydration is unauthorised", async () => {
    globalThis.fetch = (input) => {
      const url = String(input);
      if (url.includes("/me/library/songs?")) {
        return Promise.resolve(new Response(null, { status: 401 }));
      }

      return Promise.resolve(
        Response.json({
          data: [
            librarySong("i.ok", "Zionsville"),
            { id: "i.library", type: "library-songs" },
          ],
        })
      );
    };
    assert.equal(
      await fetchApplePlaylistTracks("dev-token", "user-token", "p.one"),
      null
    );

    globalThis.fetch = (input) => {
      const url = String(input);
      if (url.includes("/me/library/songs?")) {
        return Promise.resolve(new Response(null, { status: 403 }));
      }

      return Promise.resolve(
        Response.json({
          data: [
            librarySong("i.ok", "Zionsville"),
            { id: "i.library", type: "library-songs" },
          ],
        })
      );
    };
    assert.equal(
      await fetchApplePlaylistTracks("dev-token", "user-token", "p.one"),
      null
    );
  });

  it("drops earlier song batches when a later batch is unauthorised", async () => {
    const ids = Array.from(
      { length: CATALOG_ID_BATCH + 1 },
      (_unused, index) => `i.${index}`
    );
    const lastId = ids.at(-1) ?? "";
    globalThis.fetch = (input) => {
      const url = String(input);
      if (url.includes("/me/library/songs?")) {
        const requested =
          new URL(url).searchParams.get("ids")?.split(",") ?? [];
        if (requested.includes(lastId)) {
          return Promise.resolve(new Response(null, { status: 401 }));
        }

        return Promise.resolve(
          Response.json({
            data: requested.map((id) => librarySong(id, `Song ${id}`)),
          })
        );
      }

      return Promise.resolve(
        Response.json({
          data: ids.map((id) => ({ id, type: "library-songs" })),
        })
      );
    };

    assert.equal(
      await fetchApplePlaylistTracks("dev-token", "user-token", "p.one"),
      null
    );
  });

  it("rejects the playlist when the include fallback is unauthorised", async () => {
    globalThis.fetch = (input) => {
      const url = String(input);
      if (url.includes("/tracks")) {
        return Promise.resolve(Response.json({ data: [] }));
      }

      return Promise.resolve(new Response(null, { status: 401 }));
    };
    assert.equal(
      await fetchApplePlaylistTracks("dev-token", "user-token", "p.fav"),
      null
    );

    globalThis.fetch = (input) => {
      const url = String(input);
      if (url.includes("/tracks")) {
        return Promise.resolve(Response.json({ data: [] }));
      }

      return Promise.resolve(new Response(null, { status: 403 }));
    };
    assert.equal(
      await fetchApplePlaylistTracks("dev-token", "user-token", "p.fav"),
      null
    );
  });

  it("keeps an empty playlist when the include fallback has no tracks", async () => {
    globalThis.fetch = (input) => {
      const url = String(input);
      if (url.includes("/tracks")) {
        return Promise.resolve(Response.json({ data: [] }));
      }

      return Promise.resolve(
        Response.json({
          data: [
            {
              id: "p.fav",
              relationships: {},
              type: "library-playlists",
            },
          ],
        })
      );
    };

    const read = await fetchApplePlaylistTracks(
      "dev-token",
      "user-token",
      "p.fav"
    );
    assert.notEqual(read, null);
    assert.equal(read?.complete, true);
    assert.equal(read?.tracks.length, 0);
  });

  it("does not follow a library next link outside api.music.apple.com", async () => {
    const urls: string[] = [];
    globalThis.fetch = (input) => {
      urls.push(String(input));
      return Promise.resolve(
        Response.json({
          data: [
            {
              attributes: { canEdit: true, name: "Late night" },
              id: "p.one",
              type: "library-playlists",
            },
          ],
          next: "https://evil.example/x",
        })
      );
    };

    const listed = await listAppleLibraryPlaylists("dev-token", "user-token");
    assert.equal(listed?.length, 1);
    assert.equal(listed?.[0]?.applePlaylistId, "p.one");
    assert.equal(urls.length, 1);
    assert.equal(
      urls.some((url) => url.includes("evil.example")),
      false
    );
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
