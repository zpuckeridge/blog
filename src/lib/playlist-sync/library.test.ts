import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { AppleLibraryPlaylist } from "@/lib/playlist-sync/apple-playlist";
import { CURSOR_KEY, LIBRARY_KEY, TARGETS_KEY } from "@/lib/playlist-sync/kv";
import {
  buildLibrarySources,
  cursorAfterPlaylist,
  mergeLibrarySources,
  PLAYLIST_SLUG_HEX_LENGTH,
  playlistSlugFromAppleId,
  selectPlaylistBatch,
} from "@/lib/playlist-sync/library";
import { buildPlaylistSyncStatus } from "@/lib/playlist-sync/status";
import type {
  PlaylistSyncKv,
  PlaylistSyncSource,
} from "@/lib/playlist-sync/types";

const memoryKv = (): PlaylistSyncKv => {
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
  };
};

const source = (id: string, applePlaylistId = id): PlaylistSyncSource => ({
  applePlaylistId,
  id,
  name: id,
});

describe("playlist slug", () => {
  it("is a stable lowercase hash of the Apple id", async () => {
    const first = await playlistSlugFromAppleId("p.one");
    const second = await playlistSlugFromAppleId(" p.one ");
    const other = await playlistSlugFromAppleId("p.two");
    assert.equal(first, second);
    assert.notEqual(first, other);
    assert.equal(first.length, PLAYLIST_SLUG_HEX_LENGTH);
    assert.match(first, /^[a-z0-9]+$/u);
  });
});

describe("library sources", () => {
  it("drops exclusions and keeps hand-listed sources", async () => {
    const listed: AppleLibraryPlaylist[] = [
      {
        applePlaylistId: "p.one",
        canEdit: false,
        globalId: null,
        kind: null,
        name: "From Apple",
      },
      {
        applePlaylistId: "p.skip",
        canEdit: true,
        globalId: null,
        kind: null,
        name: "Skip me",
      },
      {
        applePlaylistId: "p.two",
        canEdit: true,
        globalId: null,
        kind: null,
        name: "Two",
      },
      {
        applePlaylistId: "p.two",
        canEdit: true,
        globalId: null,
        kind: null,
        name: "Two again",
      },
    ];
    const configured: PlaylistSyncSource[] = [
      {
        applePlaylistId: "p.one",
        id: "late-night",
        name: "Late night",
        spotifyPlaylistId: "sp-existing",
      },
      { applePlaylistId: "pl.catalog", id: "radio", name: "Radio" },
    ];

    const sources = await buildLibrarySources(listed, configured, [
      "p.skip",
      "p.one",
    ]);
    assert.deepEqual(
      sources.map((item) => item.applePlaylistId),
      ["p.one", "p.two", "pl.catalog"]
    );
    assert.equal(sources[0]?.id, "late-night");
    assert.equal(sources[0]?.name, "Late night");
    assert.equal(sources[0]?.spotifyPlaylistId, "sp-existing");
    assert.equal(sources[1]?.name, "Two");
    assert.equal(sources[1]?.id, await playlistSlugFromAppleId("p.two"));
    assert.equal(sources[2]?.id, "radio");
  });

  it("maps only Favourite Songs to Apple Music Favourites", async () => {
    const listed: AppleLibraryPlaylist[] = [
      {
        applePlaylistId: "p.au",
        canEdit: true,
        globalId: null,
        kind: "playlist",
        name: "Favourite Songs",
      },
      {
        applePlaylistId: "p.named",
        canEdit: true,
        globalId: null,
        kind: "playlist",
        name: "Favourite Songs",
      },
      {
        applePlaylistId: "p.us",
        canEdit: true,
        globalId: null,
        kind: null,
        name: "  Favorite   Songs ",
      },
      {
        applePlaylistId: "p.loved",
        canEdit: false,
        globalId: null,
        kind: "favorite-songs",
        name: "Morceaux favoris",
      },
      {
        applePlaylistId: "p.global",
        canEdit: false,
        globalId: "pl.favourite-songs",
        kind: "playlist",
        name: "Songs I love",
      },
      {
        applePlaylistId: "p.mine",
        canEdit: true,
        globalId: null,
        kind: null,
        name: "My Favourite Songs",
      },
      {
        applePlaylistId: "p.two",
        canEdit: true,
        globalId: null,
        kind: "playlist",
        name: "Two",
      },
    ];
    const sources = await buildLibrarySources(
      listed,
      [
        {
          applePlaylistId: "p.named",
          id: "hand",
          name: "Keep this",
        },
      ],
      []
    );

    const nameOf = (applePlaylistId: string): string | undefined =>
      sources.find((item) => item.applePlaylistId === applePlaylistId)?.name;
    assert.equal(nameOf("p.au"), "Apple Music Favourites");
    assert.equal(nameOf("p.named"), "Keep this");
    assert.equal(nameOf("p.us"), "Apple Music Favourites");
    assert.equal(nameOf("p.loved"), "Apple Music Favourites");
    assert.equal(nameOf("p.global"), "Apple Music Favourites");
    assert.equal(nameOf("p.mine"), "My Favourite Songs");
    assert.equal(nameOf("p.two"), "Two");
  });

  it("renames a stored Favourite Songs row and leaves other names", () => {
    const merged = mergeLibrarySources(
      [
        { applePlaylistId: "p.fav", id: "fav", name: "Favourite Songs" },
        { applePlaylistId: "p.two", id: "two", name: "Two" },
        { applePlaylistId: "p.hand", id: "old", name: "Favourite Songs" },
      ],
      [{ applePlaylistId: "p.hand", id: "hand", name: "Keep this" }]
    );
    assert.deepEqual(
      merged.map((item) => [item.applePlaylistId, item.id, item.name]),
      [
        ["p.fav", "fav", "Apple Music Favourites"],
        ["p.two", "two", "Two"],
        ["p.hand", "hand", "Keep this"],
      ]
    );
  });
});

describe("playlist cursor", () => {
  it("walks a batch and wraps to the start", () => {
    const sources = ["a", "b", "c", "d", "e", "f", "g"].map((id) => source(id));
    const first = selectPlaylistBatch(sources, null, 5);
    assert.deepEqual(
      first.batch.map((item) => item.id),
      ["a", "b", "c", "d", "e"]
    );
    assert.equal(first.nextCursor, "f");

    const wrapped = selectPlaylistBatch(sources, first.nextCursor, 5);
    assert.deepEqual(
      wrapped.batch.map((item) => item.id),
      ["f", "g"]
    );
    assert.equal(wrapped.nextCursor, "a");
    const again = selectPlaylistBatch(sources, wrapped.nextCursor, 5);
    assert.deepEqual(
      again.batch.map((item) => item.id),
      ["a", "b", "c", "d", "e"]
    );

    const missing = selectPlaylistBatch(sources, "gone", 5);
    assert.deepEqual(
      missing.batch.map((item) => item.id),
      ["a", "b", "c", "d", "e"]
    );

    const tiny = selectPlaylistBatch(sources.slice(0, 2), null, 5);
    assert.deepEqual(
      tiny.batch.map((item) => item.id),
      ["a", "b"]
    );
    assert.equal(tiny.nextCursor, "a");
    assert.deepEqual(selectPlaylistBatch([], "a", 5).batch, []);
  });

  it("moves the cursor to the next playlist, then to the batch cursor", () => {
    const ids = [{ id: "a" }, { id: "b" }, { id: "c" }];
    assert.equal(cursorAfterPlaylist(ids, 0, "a"), "b");
    assert.equal(cursorAfterPlaylist(ids, 1, "a"), "c");
    assert.equal(cursorAfterPlaylist(ids, 2, "a"), "a");
  });
});

describe("playlist sync status", () => {
  it("reports the mode, the library, the cursor, and target ids", async () => {
    const kv = memoryKv();
    await kv.put(CURSOR_KEY, JSON.stringify({ nextId: "f" }));
    await kv.put(
      LIBRARY_KEY,
      JSON.stringify({
        found: 2,
        playlists: [
          { applePlaylistId: "p.one", id: "late-night", name: "Late night" },
          { applePlaylistId: "p.two", id: "two", name: "Two" },
        ],
      })
    );
    await kv.put(
      TARGETS_KEY,
      JSON.stringify({
        two: { youtubePlaylistId: "yt-2" },
      })
    );

    const status = await buildPlaylistSyncStatus(kv, {}, 1_700_000_000_000);
    assert.equal(status.mode, "all-library");
    assert.equal(status.playlistsFound, 2);
    assert.equal(status.cursor, "f");
    assert.equal(status.queued, false);
    assert.equal(status.queuedSourceId, null);
    assert.equal(status.nextScheduledRun, "2023-11-15T00:00:00.000Z");
    assert.equal(status.running, false);
    assert.deepEqual(status.sources, [
      {
        applePlaylistId: "p.one",
        id: "late-night",
        name: "Late night",
        spotifyPlaylistId: null,
        youtubePlaylistId: null,
      },
      {
        applePlaylistId: "p.two",
        id: "two",
        name: "Two",
        spotifyPlaylistId: null,
        youtubePlaylistId: "yt-2",
      },
    ]);
  });

  it("returns stored YouTube playlist ids without shortening them", async () => {
    const fullId = `PL${"a".repeat(32)}`;
    const legacyId = "PLY3D_fbwbF0U";
    assert.equal(fullId.length, 34);
    assert.equal(legacyId.length, 13);
    const kv = memoryKv();
    await kv.put(
      LIBRARY_KEY,
      JSON.stringify({
        found: 2,
        playlists: [
          { applePlaylistId: "p.full", id: "full", name: "Full" },
          { applePlaylistId: "p.legacy", id: "legacy", name: "Legacy" },
        ],
      })
    );
    await kv.put(
      TARGETS_KEY,
      JSON.stringify({
        full: { youtubePlaylistId: fullId },
        legacy: { youtubePlaylistId: legacyId },
      })
    );

    const status = await buildPlaylistSyncStatus(kv, {});
    const sources = status.sources as {
      id: string;
      youtubePlaylistId: string | null;
    }[];
    const full = sources.find((row) => row.id === "full");
    const legacy = sources.find((row) => row.id === "legacy");
    assert.equal(full?.youtubePlaylistId, fullId);
    assert.equal(legacy?.youtubePlaylistId, legacyId);
  });
});
