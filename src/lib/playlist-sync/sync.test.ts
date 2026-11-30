import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { secretsMatch } from "@/lib/playlist-sync/http";
import {
  negativeMatch,
  positiveMatch,
  CURSOR_KEY,
  LAST_RESULT_KEY,
  LOCK_KEY,
  QUOTA_KEY,
  TARGETS_KEY,
} from "@/lib/playlist-sync/kv";
import { resolveServiceTrack } from "@/lib/playlist-sync/resolve-match";
import {
  beginPlaylistSync,
  syncPlaylists,
  writeSyncProgress,
} from "@/lib/playlist-sync/sync";
import type { PlaylistSyncKv, SourceTrack } from "@/lib/playlist-sync/types";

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

const track: SourceTrack = {
  album: null,
  appleId: "i.1",
  artist: "Khruangbin",
  catalogId: "123",
  durationMs: 180_000,
  isrc: null,
  title: "Zionsville",
};

describe("resolveServiceTrack", () => {
  it("caches a match and does not search again", async () => {
    const kv = memoryKv();
    let searches = 0;
    const search = () => {
      searches += 1;
      return Promise.resolve([
        {
          artist: "Khruangbin",
          durationMs: 180_000,
          id: "spotify-1",
          isrc: null,
          officialAudio: false,
          title: "Zionsville",
        },
      ]);
    };

    const first = await resolveServiceTrack(
      kv,
      new Map(),
      "spotify",
      track,
      1000,
      search
    );
    const second = await resolveServiceTrack(
      kv,
      new Map(),
      "spotify",
      track,
      1000,
      search
    );

    assert.equal(first.id, "spotify-1");
    assert.equal(second.id, "spotify-1");
    assert.equal(searches, 1);
  });

  it("does not cache a quota skip", async () => {
    const kv = memoryKv();
    let searches = 0;
    const search = () => {
      searches += 1;
      return Promise.resolve("quota" as const);
    };
    const memory = new Map();
    await resolveServiceTrack(kv, memory, "youtube", track, 1000, search);
    await resolveServiceTrack(kv, memory, "youtube", track, 1000, search);
    assert.equal(searches, 2);
  });

  it("round-trips positive and negative cache records", () => {
    assert.equal(positiveMatch("abc", 10).serviceTrackId, "abc");
    assert.equal(negativeMatch(10).serviceTrackId, null);
  });
});

describe("syncPlaylists", () => {
  it("records an empty run when nothing is configured", async () => {
    const kv = memoryKv();
    const report = await syncPlaylists(kv, {}, 1_700_000_000_000);
    assert.equal(report.lockSkipped, false);
    assert.equal(report.playlists.length, 0);
    const stored = await kv.get(LAST_RESULT_KEY);
    assert.equal(stored?.includes("playlists"), true);
    assert.equal(await kv.get(LOCK_KEY), null);
  });

  it("keeps the lock until the background batch finishes", async () => {
    const base = memoryKv();
    const gate = Promise.withResolvers<boolean>();
    const kv: PlaylistSyncKv = {
      delete: (key) => base.delete(key),
      get: async (key) => {
        if (key === QUOTA_KEY) {
          await gate.promise;
        }

        return base.get(key);
      },
      put: (key, value) => base.put(key, value),
    };
    const now = 1_700_000_000_000;
    const begun = await beginPlaylistSync(kv, {}, now);
    assert.equal(begun.started, true);
    if (!begun.started) {
      return;
    }

    const busy = await beginPlaylistSync(kv, {}, now);
    assert.equal(busy.started, false);
    if (busy.started) {
      return;
    }

    assert.equal(busy.report.lockSkipped, true);
    assert.notEqual(await base.get(LOCK_KEY), null);
    gate.resolve(true);
    await begun.done;
    assert.equal(await base.get(LOCK_KEY), null);
  });

  it("saves the cursor and last result after each finished playlist", async () => {
    const kv = memoryKv();
    const startedAt = 1_700_000_000_000;
    const playlist = {
      appleCount: 1,
      appleError: null,
      appleTruncated: false,
      id: "one",
      name: "One",
      spotify: {
        added: 0,
        auth: "missing" as const,
        error: null,
        partial: false,
        playlistId: null,
        removed: 0,
        skippedWipe: false,
        unmatched: [],
        unmatchedCount: 0,
        wrote: false,
      },
      youtube: {
        added: 0,
        auth: "missing" as const,
        error: null,
        partial: false,
        playlistId: null,
        removed: 0,
        skippedWipe: false,
        unmatched: [],
        unmatchedCount: 0,
        wrote: false,
      },
    };
    await writeSyncProgress(
      kv,
      {
        finishedAt: startedAt,
        invalidSources: [],
        lockSkipped: false,
        playlists: [playlist],
        startedAt,
      },
      { nextId: "two" }
    );
    const afterFirst = await kv.get(CURSOR_KEY);
    assert.equal(afterFirst?.includes("two"), true);
    await writeSyncProgress(
      kv,
      {
        finishedAt: startedAt + 1,
        invalidSources: [],
        lockSkipped: false,
        playlists: [playlist, { ...playlist, id: "two", name: "Two" }],
        startedAt,
      },
      { nextId: "three" }
    );
    const stored = await kv.get(LAST_RESULT_KEY);
    const afterSecond = await kv.get(CURSOR_KEY);
    assert.equal(stored?.includes("two"), true);
    assert.equal(afterSecond?.includes("three"), true);
  });

  it("leaves stored targets in place when the library cannot be listed", async () => {
    const kv = memoryKv();
    await kv.put(
      TARGETS_KEY,
      JSON.stringify({ "old-playlist": { spotifyPlaylistId: "sp-1" } })
    );
    const report = await syncPlaylists(kv, {}, 1_700_000_000_000);
    assert.equal(report.playlists.length, 0);
    assert.equal(
      report.invalidSources.some((item) => item.includes("Music User Token")),
      true
    );
    const storedTargets = await kv.get(TARGETS_KEY);
    assert.equal(storedTargets?.includes("sp-1"), true);
    assert.equal(await kv.get(CURSOR_KEY), null);
  });

  it("skips while another sync holds the lock", async () => {
    const kv = memoryKv();
    const now = 1_700_000_000_000;
    await kv.put(LOCK_KEY, JSON.stringify({ startedAt: now }));
    const report = await syncPlaylists(kv, {}, now);
    assert.equal(report.lockSkipped, true);
    assert.equal(await kv.get(LAST_RESULT_KEY), null);
  });
});

describe("secretsMatch", () => {
  it("accepts the same secret and rejects a different one", async () => {
    assert.equal(await secretsMatch("playlist-admin", "playlist-admin"), true);
    assert.equal(await secretsMatch("nope", "playlist-admin"), false);
    assert.equal(await secretsMatch("", "playlist-admin"), false);
  });
});
