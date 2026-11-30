import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import { TARGETS_KEY } from "@/lib/playlist-sync/kv";
import { YOUTUBE_WRITE_DAILY_LIMIT } from "@/lib/playlist-sync/limits";
import { mirrorSpotify, mirrorYoutube } from "@/lib/playlist-sync/mirror";
import { APPLE_MUSIC_FAVOURITES_TITLE } from "@/lib/playlist-sync/mirror-name";
import type {
  PlaylistSyncKv,
  PlaylistSyncSource,
  PlaylistTargets,
  YoutubeQuotaState,
} from "@/lib/playlist-sync/types";

const originalFetch = globalThis.fetch;

const memoryKv = (): PlaylistSyncKv & {
  raw: (key: string) => string | null;
} => {
  const store = new Map<string, string>();
  return {
    delete: (key) => {
      store.delete(key);
      return Promise.resolve();
    },
    get: (key) => Promise.resolve(store.get(key) ?? null),
    put: (key, value) => {
      store.set(key, value);
      return Promise.resolve();
    },
    raw: (key) => store.get(key) ?? null,
  };
};

const source = (name: string, id = "fav"): PlaylistSyncSource => ({
  applePlaylistId: "p.fav",
  id,
  name,
});

interface RecordedCall {
  body: unknown;
  method: string;
  url: string;
}

const recordCall = (
  input: RequestInfo | URL,
  init?: RequestInit
): RecordedCall => {
  const body =
    typeof init?.body === "string" ? (JSON.parse(init.body) as unknown) : null;
  return {
    body,
    method: init?.method ?? "GET",
    url: String(input),
  };
};

describe("Favourite Songs mirrors", () => {
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("creates Spotify and YouTube playlists named Apple Music Favourites", async () => {
    const calls: RecordedCall[] = [];
    globalThis.fetch = (input, init) => {
      const call = recordCall(input, init);
      calls.push(call);
      if (call.url.includes("api.spotify.com") && call.method === "POST") {
        return Promise.resolve(Response.json({ id: "sp-new" }));
      }

      if (call.url.includes("/playlistItems")) {
        return Promise.resolve(
          Response.json({
            items: [
              {
                id: "item-1",
                snippet: {
                  resourceId: { kind: "youtube#video", videoId: "vid-1" },
                },
              },
            ],
          })
        );
      }

      if (call.method === "POST") {
        return Promise.resolve(Response.json({ id: "yt-new" }));
      }

      return Promise.resolve(Response.json({ items: [] }));
    };

    const kv = memoryKv();
    const targets: PlaylistTargets = {};
    const spotify = await mirrorSpotify(
      kv,
      targets,
      source(APPLE_MUSIC_FAVOURITES_TITLE),
      "token",
      ["track-1"],
      []
    );
    const youtube = await mirrorYoutube(
      kv,
      targets,
      source(APPLE_MUSIC_FAVOURITES_TITLE),
      "token",
      ["vid-1"],
      [],
      { day: "2026-11-30", searches: 0, writeUnits: 0 },
      "2026-11-30"
    );

    const spotifyCreate = calls.find(
      (call) => call.method === "POST" && call.url.includes("/me/playlists")
    );
    const youtubeCreate = calls.find(
      (call) =>
        call.method === "POST" && call.url.includes("youtube/v3/playlists")
    );
    assert.equal(
      (spotifyCreate?.body as { name?: string } | null)?.name,
      "Apple Music Favourites"
    );
    assert.equal(
      (youtubeCreate?.body as { snippet?: { title?: string } } | null)?.snippet
        ?.title,
      "Apple Music Favourites"
    );
    assert.equal(spotify.playlistId, "sp-new");
    assert.equal(youtube.result.playlistId, "yt-new");
    assert.equal(
      calls.filter(
        (call) => call.method === "POST" && call.url.includes("/me/playlists")
      ).length,
      1
    );
  });

  it("renames an existing mirror instead of creating another", async () => {
    const calls: RecordedCall[] = [];
    globalThis.fetch = (input, init) => {
      const call = recordCall(input, init);
      calls.push(call);
      if (call.url.includes("fields=name")) {
        return Promise.resolve(Response.json({ name: "Favourite Songs" }));
      }

      if (call.url.includes("/items") && call.method === "GET") {
        return Promise.resolve(
          Response.json({
            items: [{ item: { id: "track-1", type: "track" } }],
          })
        );
      }

      if (call.url.includes("/playlistItems")) {
        return Promise.resolve(
          Response.json({
            items: [
              {
                id: "item-1",
                snippet: {
                  resourceId: { kind: "youtube#video", videoId: "vid-1" },
                },
              },
            ],
          })
        );
      }

      if (call.url.includes("/playlists?") && call.method === "GET") {
        return Promise.resolve(
          Response.json({
            items: [{ id: "yt-old", snippet: { title: "Favorite Songs" } }],
          })
        );
      }

      return Promise.resolve(Response.json({ id: "renamed" }));
    };

    const kv = memoryKv();
    const targets: PlaylistTargets = {
      fav: { spotifyPlaylistId: "sp-old", youtubePlaylistId: "yt-old" },
    };
    await kv.put(TARGETS_KEY, JSON.stringify(targets));
    const spotify = await mirrorSpotify(
      kv,
      targets,
      source(APPLE_MUSIC_FAVOURITES_TITLE),
      "token",
      ["track-1"],
      []
    );
    const youtube = await mirrorYoutube(
      kv,
      targets,
      source(APPLE_MUSIC_FAVOURITES_TITLE),
      "token",
      ["vid-1"],
      [],
      { day: "2026-11-30", searches: 0, writeUnits: 0 },
      "2026-11-30"
    );

    assert.equal(spotify.playlistId, "sp-old");
    assert.equal(spotify.wrote, true);
    assert.equal(youtube.result.playlistId, "yt-old");
    assert.equal(youtube.result.wrote, true);
    assert.equal(youtube.quota.writeUnits, 50);
    const renamed = calls.filter((call) => call.method === "PUT");
    assert.equal(renamed.length, 2);
    assert.equal(
      (renamed[0]?.body as { name?: string } | null)?.name,
      "Apple Music Favourites"
    );
    assert.equal(
      (renamed[1]?.body as { snippet?: { title?: string } } | null)?.snippet
        ?.title,
      "Apple Music Favourites"
    );
    assert.equal(
      calls.some(
        (call) => call.method === "POST" && call.url.includes("/me/playlists")
      ),
      false
    );
    assert.equal(
      calls.some(
        (call) =>
          call.method === "POST" && call.url.includes("youtube/v3/playlists")
      ),
      false
    );
    assert.equal(targets.fav?.spotifyPlaylistId, "sp-old");
    assert.equal(targets.fav?.youtubePlaylistId, "yt-old");
  });

  it("leaves a mirror that already has the title, and other playlists", async () => {
    const calls: RecordedCall[] = [];
    globalThis.fetch = (input, init) => {
      const call = recordCall(input, init);
      calls.push(call);
      if (call.url.includes("fields=name")) {
        return Promise.resolve(
          Response.json({ name: "Apple Music Favourites" })
        );
      }

      if (call.url.includes("/items")) {
        return Promise.resolve(
          Response.json({
            items: [{ item: { id: "track-1", type: "track" } }],
          })
        );
      }

      if (call.url.includes("/playlistItems")) {
        return Promise.resolve(
          Response.json({
            items: [
              {
                id: "item-1",
                snippet: {
                  resourceId: { kind: "youtube#video", videoId: "vid-1" },
                },
              },
            ],
          })
        );
      }

      if (call.method === "GET" && call.url.includes("/playlists?")) {
        return Promise.resolve(
          Response.json({
            items: [
              { id: "yt-old", snippet: { title: "Apple Music Favourites" } },
            ],
          })
        );
      }

      return Promise.resolve(Response.json({}));
    };

    const kv = memoryKv();
    const targets: PlaylistTargets = {
      fav: { spotifyPlaylistId: "sp-old", youtubePlaylistId: "yt-old" },
      two: { spotifyPlaylistId: "sp-two", youtubePlaylistId: "yt-two" },
    };
    const quota: YoutubeQuotaState = {
      day: "2026-11-30",
      searches: 0,
      writeUnits: 0,
    };
    const favourites = await mirrorSpotify(
      kv,
      targets,
      source(APPLE_MUSIC_FAVOURITES_TITLE),
      "token",
      ["track-1"],
      []
    );
    await mirrorYoutube(
      kv,
      targets,
      source(APPLE_MUSIC_FAVOURITES_TITLE),
      "token",
      ["vid-1"],
      [],
      quota,
      quota.day
    );
    calls.length = 0;
    const other = await mirrorSpotify(
      kv,
      targets,
      source("Two", "two"),
      "token",
      ["track-1"],
      []
    );
    await mirrorYoutube(
      kv,
      targets,
      source("Two", "two"),
      "token",
      ["vid-1"],
      [],
      quota,
      quota.day
    );

    assert.equal(favourites.wrote, false);
    assert.equal(other.playlistId, "sp-two");
    assert.equal(other.wrote, false);
    assert.equal(
      calls.some((call) => call.method === "PUT" || call.method === "POST"),
      false
    );
    assert.equal(
      calls.some((call) => call.url.includes("fields=name")),
      false
    );
    assert.equal(
      calls.some((call) => call.url.includes("youtube/v3/playlists?")),
      false
    );
  });

  it("does not create a playlist when the current title cannot be read", async () => {
    const calls: RecordedCall[] = [];
    globalThis.fetch = (input, init) => {
      const call = recordCall(input, init);
      calls.push(call);
      if (
        call.url.includes("fields=name") ||
        call.url.includes("/playlists?")
      ) {
        return Promise.resolve(Response.json({}));
      }

      return Promise.resolve(
        Response.json({
          items: [{ item: { id: "track-1", type: "track" } }],
        })
      );
    };

    const kv = memoryKv();
    const targets: PlaylistTargets = { fav: { spotifyPlaylistId: "sp-old" } };
    const result = await mirrorSpotify(
      kv,
      targets,
      source(APPLE_MUSIC_FAVOURITES_TITLE),
      "token",
      ["track-1"],
      []
    );
    assert.equal(result.playlistId, "sp-old");
    assert.equal(result.wrote, false);
    assert.equal(
      calls.some((call) => call.method === "POST" || call.method === "PUT"),
      false
    );
  });

  it("skips a YouTube rename when the write budget is spent", async () => {
    const calls: RecordedCall[] = [];
    globalThis.fetch = (input, init) => {
      const call = recordCall(input, init);
      calls.push(call);
      if (call.url.includes("/playlists?")) {
        return Promise.resolve(
          Response.json({
            items: [{ id: "yt-old", snippet: { title: "Favourite Songs" } }],
          })
        );
      }

      return Promise.resolve(
        Response.json({
          items: [
            {
              id: "item-1",
              snippet: {
                resourceId: { kind: "youtube#video", videoId: "vid-1" },
              },
            },
          ],
        })
      );
    };

    const kv = memoryKv();
    const targets: PlaylistTargets = { fav: { youtubePlaylistId: "yt-old" } };
    const mirrored = await mirrorYoutube(
      kv,
      targets,
      source(APPLE_MUSIC_FAVOURITES_TITLE),
      "token",
      ["vid-1"],
      [],
      {
        day: "2026-11-30",
        searches: 0,
        writeUnits: YOUTUBE_WRITE_DAILY_LIMIT,
      },
      "2026-11-30"
    );
    assert.equal(mirrored.result.playlistId, "yt-old");
    assert.equal(mirrored.result.partial, true);
    assert.equal(mirrored.result.wrote, false);
    assert.equal(mirrored.quota.writeUnits, YOUTUBE_WRITE_DAILY_LIMIT);
    assert.equal(
      calls.some((call) => call.method === "PUT" || call.method === "POST"),
      false
    );
  });
});
