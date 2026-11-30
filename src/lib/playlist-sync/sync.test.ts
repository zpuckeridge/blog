import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import { APPLE_MUSIC_USER_TOKEN_KV_KEY } from "@/lib/apple-music-kv";
import { secretsMatch } from "@/lib/playlist-sync/http";
import {
  negativeMatch,
  positiveMatch,
  CURSOR_KEY,
  LAST_RESULT_KEY,
  LOCK_KEY,
  QUOTA_KEY,
  RUN_REQUEST_KEY,
  SPOTIFY_REFRESH_KEY,
  TARGETS_KEY,
  workKey,
} from "@/lib/playlist-sync/kv";
import { playlistSlugFromAppleId } from "@/lib/playlist-sync/library";
import { resolveServiceTrack } from "@/lib/playlist-sync/resolve-match";
import {
  nextPlaylistSyncRun,
  queuePlaylistSync,
} from "@/lib/playlist-sync/schedule";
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
      deferred: false,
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

const appleSigningEnv = async (): Promise<{
  APPLE_MUSIC_KEY_ID: string;
  APPLE_MUSIC_PRIVATE_KEY: string;
  APPLE_MUSIC_TEAM_ID: string;
}> => {
  const key = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign"]
  );
  const pkcs8 = await crypto.subtle.exportKey("pkcs8", key.privateKey);
  const bytes = new Uint8Array(pkcs8);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCodePoint(byte);
  }

  return {
    APPLE_MUSIC_KEY_ID: "KEYID12345",
    APPLE_MUSIC_PRIVATE_KEY: `-----BEGIN PRIVATE KEY-----\n${btoa(binary)}\n-----END PRIVATE KEY-----`,
    APPLE_MUSIC_TEAM_ID: "TEAMID1234",
  };
};

const songPage = (id: string, next: string | null): unknown => ({
  data: [
    {
      attributes: {
        artistName: "Khruangbin",
        durationInMillis: 180_000,
        isrc: "USRC17607839",
        name: "Zionsville",
      },
      id,
      type: "library-songs",
    },
  ],
  next,
});

describe("manual runs", () => {
  it("queues the next cron without taking the lock", async () => {
    const kv = memoryKv();
    const now = Date.UTC(2026, 10, 30, 5, 59, 0);
    const queued = await queuePlaylistSync(kv, now, "favourite-songs");
    assert.equal(queued.queued, true);
    assert.equal(queued.nextScheduledRun, "2026-11-30T06:00:00.000Z");
    assert.equal(await kv.get(LOCK_KEY), null);
    const request = await kv.get(RUN_REQUEST_KEY);
    assert.equal(request?.includes("favourite-songs"), true);
  });

  it("names the following cron when the request lands on a boundary", () => {
    assert.equal(
      nextPlaylistSyncRun(Date.UTC(2026, 10, 30, 6, 0, 0)),
      "2026-11-30T12:00:00.000Z"
    );
    assert.equal(
      nextPlaylistSyncRun(Date.UTC(2026, 10, 30, 23, 30, 0)),
      "2026-12-01T00:00:00.000Z"
    );
    assert.equal(
      nextPlaylistSyncRun(Date.UTC(2026, 10, 30, 0, 0, 0)),
      "2026-11-30T06:00:00.000Z"
    );
  });

  it("refuses to queue while a sync holds the lock", async () => {
    const kv = memoryKv();
    const now = Date.UTC(2026, 10, 30, 5, 59, 0);
    await queuePlaylistSync(kv, now, "favourite-songs");
    await kv.put(LOCK_KEY, JSON.stringify({ owner: "cron", startedAt: now }));
    const busy = await queuePlaylistSync(kv, now, "other");
    assert.equal(busy.queued, false);
    const request = await kv.get(RUN_REQUEST_KEY);
    assert.equal(request?.includes("favourite-songs"), true);
    assert.equal(request?.includes("other"), false);
  });

  it("clears a queued batch when the cron runs", async () => {
    const kv = memoryKv();
    await queuePlaylistSync(kv, 1_700_000_000_000);
    const report = await syncPlaylists(kv, {}, 1_700_000_000_000);
    assert.equal(report.lockSkipped, false);
    assert.equal(await kv.get(RUN_REQUEST_KEY), null);
    assert.equal(await kv.get(LOCK_KEY), null);
  });

  it("keeps a queued request when the lock is already held", async () => {
    const kv = memoryKv();
    const now = 1_700_000_000_000;
    await queuePlaylistSync(kv, now, "favourite-songs");
    await kv.put(LOCK_KEY, JSON.stringify({ owner: "cron", startedAt: now }));
    const report = await syncPlaylists(kv, {}, now);
    assert.equal(report.lockSkipped, true);
    const request = await kv.get(RUN_REQUEST_KEY);
    assert.equal(request?.includes("favourite-songs"), true);
  });
});

describe("large playlists", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("leaves the cursor on the current playlist when the time budget is already spent", async () => {
    const kv = memoryKv();
    await kv.put(APPLE_MUSIC_USER_TOKEN_KV_KEY, "user-token");
    const urls: string[] = [];
    globalThis.fetch = (input) => {
      const url = String(input);
      urls.push(url);
      return Promise.resolve(
        Response.json({
          data: [
            {
              attributes: { canEdit: true, name: "Favourite Songs" },
              id: "p.fav",
              type: "library-playlists",
            },
          ],
        })
      );
    };

    const env = await appleSigningEnv();
    const report = await syncPlaylists(kv, env, 1_700_000_000_000, undefined, {
      clock: () => 10,
      deadlineMs: 1,
    });
    const slug = await playlistSlugFromAppleId("p.fav");
    assert.equal(report.playlists.length, 0);
    assert.equal(await kv.get(LOCK_KEY), null);
    const cursor = await kv.get(CURSOR_KEY);
    assert.equal(cursor?.includes(slug), true);
    assert.equal(
      urls.some((url) => url.includes("/tracks")),
      false
    );
  });

  it("renews the lock while Apple pages are read", async () => {
    const kv = memoryKv();
    await kv.put(APPLE_MUSIC_USER_TOKEN_KV_KEY, "user-token");
    const now = 1_700_000_000_000;
    let time = now;
    const seen: number[] = [];
    globalThis.fetch = async (input) => {
      const url = String(input);
      if (url.includes("/tracks")) {
        const raw = await kv.get(LOCK_KEY);
        const startedAt = JSON.parse(raw ?? "{}").startedAt as number;
        seen.push(startedAt);
        const page = seen.length;
        time += 61_000;
        return Response.json(
          songPage(
            `i.${page}`,
            page === 1
              ? "/v1/me/library/playlists/p.fav/tracks?offset=100"
              : null
          )
        );
      }

      return Response.json({
        data: [
          {
            attributes: { canEdit: true, name: "Favourite Songs" },
            id: "p.fav",
            type: "library-playlists",
          },
        ],
      });
    };

    const env = await appleSigningEnv();
    await syncPlaylists(kv, env, now, undefined, { clock: () => time });
    assert.equal(seen.length, 2);
    assert.ok(seen[1] !== undefined && seen[0] !== undefined);
    assert.ok((seen[1] ?? 0) > (seen[0] ?? 0));
    assert.equal(await kv.get(LOCK_KEY), null);
  });

  it("appends the remaining Spotify chunks instead of replacing the playlist", async () => {
    const kv = memoryKv();
    await kv.put(APPLE_MUSIC_USER_TOKEN_KV_KEY, "user-token");
    await kv.put(SPOTIFY_REFRESH_KEY, "refresh-token");
    const slug = await playlistSlugFromAppleId("p.fav");
    const spotifyIds = Array.from(
      { length: 150 },
      (_unused, index) => `track-${index}`
    );
    await kv.put(
      TARGETS_KEY,
      JSON.stringify({ [slug]: { spotifyPlaylistId: "sp-fav" } })
    );
    await kv.put(
      workKey(slug),
      JSON.stringify({
        appleComplete: true,
        appleNext: null,
        applePlaylistId: "p.fav",
        appleTruncated: false,
        catalogPending: false,
        matchedThrough: 1,
        sourceId: slug,
        spotifyDone: false,
        spotifyIds,
        spotifyUnmatched: [],
        spotifyUnmatchedCount: 0,
        spotifyWritten: 100,
        tracks: [
          {
            album: null,
            appleId: "i.1",
            artist: "Khruangbin",
            catalogId: null,
            durationMs: 180_000,
            isrc: "USRC17607839",
            title: "Zionsville",
          },
        ],
        updatedAt: 1,
        youtubeDone: false,
        youtubeIds: [],
        youtubeUnmatched: [],
        youtubeUnmatchedCount: 0,
      })
    );

    const writes: { count: number; method: string }[] = [];
    globalThis.fetch = (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url.includes("accounts.spotify.com")) {
        return Promise.resolve(Response.json({ access_token: "access" }));
      }

      if (url.includes("/items")) {
        const body = JSON.parse(String(init?.body)) as { uris: string[] };
        writes.push({ count: body.uris.length, method });
        return Promise.resolve(Response.json({ snapshot_id: "snap" }));
      }

      return Promise.resolve(
        Response.json({
          data: [
            {
              attributes: { canEdit: true, name: "Favourite Songs" },
              id: "p.fav",
              type: "library-playlists",
            },
          ],
        })
      );
    };

    const env = await appleSigningEnv();
    const report = await syncPlaylists(
      kv,
      { ...env, SPOTIFY_CLIENT_ID: "client", SPOTIFY_CLIENT_SECRET: "secret" },
      1_700_000_000_000,
      undefined,
      { pause: () => Promise.resolve() }
    );
    assert.equal(report.playlists[0]?.deferred, false);
    assert.equal(report.playlists[0]?.spotify.wrote, true);
    assert.deepEqual(writes, [{ count: 50, method: "POST" }]);
    assert.equal(await kv.get(workKey(slug)), null);
    assert.equal(await kv.get(LOCK_KEY), null);
  });
});

describe("secretsMatch", () => {
  it("accepts the same secret and rejects a different one", async () => {
    assert.equal(await secretsMatch("playlist-admin", "playlist-admin"), true);
    assert.equal(await secretsMatch("nope", "playlist-admin"), false);
    assert.equal(await secretsMatch("", "playlist-admin"), false);
  });
});
