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
  parsePlaylistWork,
  QUOTA_KEY,
  RUN_REQUEST_KEY,
  SPOTIFY_REFRESH_KEY,
  TARGETS_KEY,
  workKey,
  YOUTUBE_REFRESH_KEY,
} from "@/lib/playlist-sync/kv";
import { playlistSlugFromAppleId } from "@/lib/playlist-sync/library";
import { SYNC_LOCK_TTL_SECONDS } from "@/lib/playlist-sync/limits";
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
import type {
  KvWriteOptions,
  PlaylistSyncKv,
  SourceTrack,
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

const retryTrack = {
  album: null,
  appleId: "i.1",
  artist: "Khruangbin",
  catalogId: null,
  durationMs: 180_000,
  isrc: "USRC17607839",
  title: "Zionsville",
};

const unmatchedRetry = (reason: string) => ({
  appleId: retryTrack.appleId,
  artist: retryTrack.artist,
  isrc: retryTrack.isrc,
  reason,
  title: retryTrack.title,
});

const retryWork = (slug: string, youtubeDone: boolean) => ({
  appleComplete: true,
  appleNext: null,
  applePlaylistId: "p.one",
  appleTruncated: false,
  catalogPending: false,
  matchedThrough: 1,
  sourceId: slug,
  spotifyDone: false,
  spotifyIds: [],
  spotifyUnmatched: [unmatchedRetry("Spotify search failed.")],
  spotifyUnmatchedCount: 1,
  spotifyWritten: 0,
  tracks: [retryTrack],
  updatedAt: 1,
  youtubeDone,
  youtubeIds: ["vid-1"],
  youtubeUnmatched: [unmatchedRetry("YouTube search failed.")],
  youtubeUnmatchedCount: 1,
});

/** Under the deadline for the batch check, then out of time before writes. */
const stalledClock = (): (() => number) => {
  let ticks = 0;
  return () => {
    ticks += 1;
    return ticks <= 2 ? 1000 : 10_000;
  };
};

const json = (body: unknown): Promise<Response> =>
  Promise.resolve(Response.json(body));

const libraryListing = (): Promise<Response> =>
  json({
    data: [
      {
        attributes: { canEdit: true, name: "Late night" },
        id: "p.one",
        type: "library-playlists",
      },
    ],
  });

const spotifyHit = (): Promise<Response> =>
  json({
    tracks: {
      items: [
        {
          artists: [{ name: "Khruangbin" }],
          duration_ms: 180_000,
          external_ids: { isrc: "USRC17607839" },
          id: "sp-track",
          name: "Zionsville",
          type: "track",
        },
      ],
    },
  });

interface StubRoute {
  method?: string;
  part: string;
  respond: () => Promise<Response>;
}

const tokenUrl = (url: string): boolean =>
  url.includes("accounts.spotify.com") || url.includes("oauth2.googleapis.com");

const stubResponse = (
  url: string,
  method: string,
  routes: readonly StubRoute[]
): Promise<Response> | null => {
  if (tokenUrl(url)) {
    return json({ access_token: "access" });
  }

  const route = routes.find(
    (item) =>
      url.includes(item.part) &&
      (item.method === undefined || item.method === method)
  );
  return route ? route.respond() : null;
};

const LIBRARY_ROUTES: readonly StubRoute[] = [
  { part: "api.music.apple.com", respond: libraryListing },
];

const SPOTIFY_ROUTES: readonly StubRoute[] = [
  ...LIBRARY_ROUTES,
  { part: "api.spotify.com/v1/search", respond: spotifyHit },
  {
    method: "POST",
    part: "/me/playlists",
    respond: () => json({ id: "sp-new" }),
  },
  {
    method: "GET",
    part: "/items",
    respond: () => json({ items: [] }),
  },
  {
    method: "POST",
    part: "/items",
    respond: () => json({ snapshot_id: "snap" }),
  },
];

const MIRROR_ROUTES: readonly StubRoute[] = [
  ...SPOTIFY_ROUTES,
  {
    part: "youtube/v3/search",
    respond: () => json({ items: [{ id: { videoId: "vid-new" } }] }),
  },
  {
    part: "youtube/v3/videos",
    respond: () =>
      json({
        items: [
          {
            contentDetails: { duration: "PT3M" },
            id: "vid-new",
            snippet: {
              channelTitle: "Khruangbin - Topic",
              title: "Zionsville",
            },
          },
        ],
      }),
  },
  {
    method: "POST",
    part: "youtube/v3/playlists",
    respond: () => json({ id: "yt-new" }),
  },
  {
    method: "GET",
    part: "playlistItems",
    respond: () => json({ items: [] }),
  },
];

const recordYoutubeInsert = (
  init: RequestInit | undefined,
  inserted: string[]
): void => {
  const body = JSON.parse(String(init?.body)) as {
    snippet?: { resourceId?: { videoId?: string } };
  };
  const videoId = body.snippet?.resourceId?.videoId;
  if (videoId) {
    inserted.push(videoId);
  }
};

const mirrorFetch =
  (inserted: string[]) =>
  (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    const method = init?.method ?? "GET";
    if (url.includes("playlistItems") && method === "POST") {
      recordYoutubeInsert(init, inserted);
      return json({ id: "item-1" });
    }

    return stubResponse(url, method, MIRROR_ROUTES) ?? json({});
  };

const recordingFetch =
  (urls: string[], routes: readonly StubRoute[]) =>
  (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    urls.push(url);
    return stubResponse(url, init?.method ?? "GET", routes) ?? json({});
  };

const syncCredentials = (
  env: Awaited<ReturnType<typeof appleSigningEnv>>
): Awaited<ReturnType<typeof appleSigningEnv>> & {
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  SPOTIFY_CLIENT_ID: string;
  SPOTIFY_CLIENT_SECRET: string;
} => ({
  ...env,
  GOOGLE_CLIENT_ID: "google-client",
  GOOGLE_CLIENT_SECRET: "google-secret",
  SPOTIFY_CLIENT_ID: "client",
  SPOTIFY_CLIENT_SECRET: "secret",
});

const seedRetry = async (
  youtubeDone: boolean
): Promise<{
  env: Awaited<ReturnType<typeof appleSigningEnv>>;
  kv: PlaylistSyncKv;
  slug: string;
}> => {
  const kv = memoryKv();
  await kv.put(APPLE_MUSIC_USER_TOKEN_KV_KEY, "user-token");
  await kv.put(SPOTIFY_REFRESH_KEY, "refresh-token");
  await kv.put(YOUTUBE_REFRESH_KEY, "refresh-token");
  const slug = await playlistSlugFromAppleId("p.one");
  await kv.put(workKey(slug), JSON.stringify(retryWork(slug, youtubeDone)));
  return { env: await appleSigningEnv(), kv, slug };
};

const kvDeleteError = (retryAfter?: string): Error => {
  const error = new Error("KV DELETE failed: 429 Too Many Requests");
  if (retryAfter !== undefined) {
    Object.assign(error, { retryAfter });
  }

  return error;
};

const captureConsole = (): {
  errors: string[];
  restore: () => void;
  warnings: string[];
} => {
  const warnings: string[] = [];
  const errors: string[] = [];
  const originalWarn = console.warn;
  const originalError = console.error;
  console.warn = (...args: unknown[]) => {
    warnings.push(args.map(String).join(" "));
  };
  console.error = (...args: unknown[]) => {
    errors.push(args.map(String).join(" "));
  };

  return {
    errors,
    restore: () => {
      console.warn = originalWarn;
      console.error = originalError;
    },
    warnings,
  };
};

const lockReleaseKv = (
  onLockDelete: (base: PlaylistSyncKv) => Promise<void>,
  get?: (key: string, base: PlaylistSyncKv) => Promise<string | null>
): {
  kv: PlaylistSyncKv;
  lockDeletes: () => number;
  puts: KvWriteOptions[];
} => {
  const base = memoryKv();
  const puts: KvWriteOptions[] = [];
  let lockDeletes = 0;
  const kv: PlaylistSyncKv = {
    delete: (key) => {
      if (key !== LOCK_KEY) {
        return base.delete(key);
      }

      lockDeletes += 1;
      return onLockDelete(base);
    },
    get: (key) => (get ? get(key, base) : base.get(key)),
    put: (key, value, options) => {
      if (key === LOCK_KEY) {
        puts.push(options ?? {});
      }

      return base.put(key, value);
    },
  };

  return { kv, lockDeletes: () => lockDeletes, puts };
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

const recordWait =
  (waits: number[]) =>
  (ms: number): Promise<void> => {
    waits.push(ms);
    return Promise.resolve();
  };

describe("lock release", () => {
  const now = 1_700_000_000_000;

  it("deletes the lock after spacing it from the last write", async () => {
    const waits: number[] = [];
    const logs = captureConsole();
    const { kv, lockDeletes, puts } = lockReleaseKv((base) =>
      base.delete(LOCK_KEY)
    );

    try {
      const report = await syncPlaylists(kv, {}, now, undefined, {
        clock: () => now,
        pause: recordWait(waits),
      });
      assert.equal(report.lockSkipped, false);
      assert.equal(await kv.get(LOCK_KEY), null);
      assert.equal(lockDeletes(), 1);
      assert.deepEqual(waits, [1000]);
      assert.equal(puts[0]?.expirationTtl, SYNC_LOCK_TTL_SECONDS);
      assert.equal(logs.warnings.length, 0);
    } finally {
      logs.restore();
    }
  });

  it("retries a KV delete 429 and then releases the lock", async () => {
    const waits: number[] = [];
    const logs = captureConsole();
    let failed = false;
    const { kv, lockDeletes, puts } = lockReleaseKv((base) => {
      if (!failed) {
        failed = true;
        return Promise.reject(kvDeleteError("2"));
      }

      return base.delete(LOCK_KEY);
    });

    try {
      const report = await syncPlaylists(kv, {}, now, undefined, {
        clock: () => now,
        pause: recordWait(waits),
      });
      assert.equal(report.lockSkipped, false);
      assert.equal(
        report.invalidSources.some((item) => item.includes("KV DELETE")),
        false
      );
      assert.equal(await kv.get(LOCK_KEY), null);
      assert.equal(lockDeletes(), 2);
      assert.deepEqual(waits, [1000, 2000]);
      assert.equal(puts[0]?.expirationTtl, SYNC_LOCK_TTL_SECONDS);
      assert.equal(logs.warnings.length, 0);
    } finally {
      logs.restore();
    }
  });

  it("warns and keeps going when KV delete stays rate limited", async () => {
    const waits: number[] = [];
    const logs = captureConsole();
    const { kv, lockDeletes, puts } = lockReleaseKv(() =>
      Promise.reject(kvDeleteError())
    );

    try {
      const report = await syncPlaylists(kv, {}, now, undefined, {
        clock: () => now,
        pause: recordWait(waits),
      });
      assert.equal(report.lockSkipped, false);
      assert.equal(
        report.invalidSources.some((item) => item.includes("KV DELETE")),
        false
      );
      assert.notEqual(await kv.get(LOCK_KEY), null);
      assert.equal(lockDeletes(), 4);
      assert.deepEqual(waits, [1000, 1000, 2000, 4000]);
      assert.equal(puts[0]?.expirationTtl, SYNC_LOCK_TTL_SECONDS);
      assert.equal(logs.warnings.length, 1);
      assert.equal(logs.warnings[0]?.includes("expires on its own"), true);
      assert.equal(logs.warnings[0]?.includes("429"), true);
    } finally {
      logs.restore();
    }
  });

  it("still reports a sync failure when lock release is rate limited", async () => {
    const waits: number[] = [];
    const logs = captureConsole();
    const { kv } = lockReleaseKv(
      () => Promise.reject(kvDeleteError()),
      (key, base) => {
        if (key === QUOTA_KEY) {
          return Promise.reject(new Error("quota store unavailable"));
        }

        return base.get(key);
      }
    );

    try {
      const report = await syncPlaylists(kv, {}, now, undefined, {
        clock: () => now,
        pause: recordWait(waits),
      });
      assert.equal(
        report.invalidSources.includes("quota store unavailable"),
        true
      );
      assert.equal(
        report.invalidSources.some((item) => item.includes("KV DELETE")),
        false
      );
      assert.equal(
        logs.errors.some((line) => line.includes("quota store")),
        true
      );
      assert.equal(logs.warnings.length, 1);
    } finally {
      logs.restore();
    }
  });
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

  it("writes YouTube when Spotify playlist reads keep failing", async () => {
    const kv = memoryKv();
    await kv.put(APPLE_MUSIC_USER_TOKEN_KV_KEY, "user-token");
    await kv.put(SPOTIFY_REFRESH_KEY, "refresh-token");
    await kv.put(YOUTUBE_REFRESH_KEY, "refresh-token");
    const slug = await playlistSlugFromAppleId("p.one");
    await kv.put(
      TARGETS_KEY,
      JSON.stringify({ [slug]: { spotifyPlaylistId: "sp-ok" } })
    );
    await kv.put(
      workKey(slug),
      JSON.stringify({
        appleComplete: true,
        appleNext: null,
        applePlaylistId: "p.one",
        appleTruncated: false,
        catalogPending: false,
        matchedThrough: 1,
        sourceId: slug,
        spotifyDone: false,
        spotifyIds: ["sp-track"],
        spotifyUnmatched: [],
        spotifyUnmatchedCount: 0,
        spotifyWritten: 0,
        tracks: [track],
        updatedAt: 1,
        youtubeDone: false,
        youtubeIds: ["vid-1"],
        youtubeUnmatched: [],
        youtubeUnmatchedCount: 0,
      })
    );

    let spotifyReads = 0;
    let youtubeInserts = 0;
    globalThis.fetch = (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (
        url.includes("accounts.spotify.com") ||
        url.includes("oauth2.googleapis.com")
      ) {
        return Promise.resolve(Response.json({ access_token: "access" }));
      }

      if (url.includes("api.music.apple.com")) {
        return Promise.resolve(
          Response.json({
            data: [
              {
                attributes: { canEdit: true, name: "okay" },
                id: "p.one",
                type: "library-playlists",
              },
            ],
          })
        );
      }

      if (url.includes("/items") && method === "GET") {
        spotifyReads += 1;
        return Promise.resolve(new Response("unavailable", { status: 503 }));
      }

      if (url.includes("youtube/v3/playlists") && method === "POST") {
        return Promise.resolve(Response.json({ id: "yt-new" }));
      }

      if (url.includes("playlistItems") && method === "POST") {
        youtubeInserts += 1;
        return Promise.resolve(Response.json({ id: "item-1" }));
      }

      if (url.includes("playlistItems")) {
        return Promise.resolve(Response.json({ items: [] }));
      }

      return Promise.resolve(Response.json({}));
    };

    const env = await appleSigningEnv();
    const report = await syncPlaylists(
      kv,
      {
        ...env,
        GOOGLE_CLIENT_ID: "google-client",
        GOOGLE_CLIENT_SECRET: "google-secret",
        SPOTIFY_CLIENT_ID: "client",
        SPOTIFY_CLIENT_SECRET: "secret",
      },
      1_700_000_000_000,
      undefined,
      { pause: () => Promise.resolve() }
    );
    const [playlist] = report.playlists;
    assert.equal(spotifyReads, 4);
    assert.equal(youtubeInserts, 1);
    assert.equal(playlist?.deferred, true);
    assert.match(playlist?.spotify.error ?? "", /503/u);
    assert.equal(playlist?.youtube.wrote, true);
    assert.equal(playlist?.youtube.playlistId, "yt-new");
    assert.notEqual(await kv.get(workKey(slug)), null);
    const cursor = await kv.get(CURSOR_KEY);
    assert.equal(cursor?.includes(slug), true);
  });

  it("still mirrors Spotify when a YouTube search fails", async () => {
    const kv = memoryKv();
    await kv.put(APPLE_MUSIC_USER_TOKEN_KV_KEY, "user-token");
    await kv.put(SPOTIFY_REFRESH_KEY, "refresh-token");
    await kv.put(YOUTUBE_REFRESH_KEY, "refresh-token");
    const slug = await playlistSlugFromAppleId("p.fav");
    globalThis.fetch = (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (
        url.includes("accounts.spotify.com") ||
        url.includes("oauth2.googleapis.com")
      ) {
        return Promise.resolve(Response.json({ access_token: "access" }));
      }

      if (url.includes("/me/library/playlists") && !url.includes("/tracks")) {
        return Promise.resolve(
          Response.json({
            data: [
              {
                attributes: { canEdit: false, name: "Favourite Songs" },
                id: "p.fav",
                type: "library-playlists",
              },
            ],
          })
        );
      }

      if (url.includes("/tracks")) {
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

      if (url.includes("api.spotify.com/v1/search")) {
        return Promise.resolve(
          Response.json({
            tracks: {
              items: [
                {
                  artists: [{ name: "Khruangbin" }],
                  duration_ms: 180_000,
                  external_ids: { isrc: "USRC17607839" },
                  id: "sp-track",
                  name: "Zionsville",
                  type: "track",
                },
              ],
            },
          })
        );
      }

      if (url.includes("/me/playlists") && method === "POST") {
        return Promise.resolve(Response.json({ id: "sp-fav" }));
      }

      if (url.includes("/items") && method === "GET") {
        return Promise.resolve(Response.json({ items: [] }));
      }

      if (url.includes("/items")) {
        return Promise.resolve(Response.json({ snapshot_id: "snap" }));
      }

      if (url.includes("youtube/v3/search")) {
        return Promise.resolve(new Response("unavailable", { status: 500 }));
      }

      return Promise.resolve(Response.json({ items: [] }));
    };

    const env = await appleSigningEnv();
    const report = await syncPlaylists(
      kv,
      {
        ...env,
        GOOGLE_CLIENT_ID: "google-client",
        GOOGLE_CLIENT_SECRET: "google-secret",
        SPOTIFY_CLIENT_ID: "client",
        SPOTIFY_CLIENT_SECRET: "secret",
      },
      1_700_000_000_000,
      undefined,
      { pause: () => Promise.resolve() }
    );
    const [playlist] = report.playlists;
    assert.equal(playlist?.name, "Apple Music Favourites");
    assert.equal(playlist?.spotify.playlistId, "sp-fav");
    assert.equal(playlist?.spotify.wrote, true);
    assert.equal(playlist?.deferred, false);
    const targets = await kv.get(TARGETS_KEY);
    assert.equal(targets?.includes("sp-fav"), true);
    assert.equal(targets?.includes(slug), true);
  });

  it("clears unfinished YouTube ids when Spotify matching must be retried", async () => {
    const { env, kv, slug } = await seedRetry(false);
    const credentials = syncCredentials(env);
    globalThis.fetch = (input) =>
      stubResponse(String(input), "GET", LIBRARY_ROUTES) ?? json({});

    const stalled = await syncPlaylists(
      kv,
      credentials,
      1_700_000_000_000,
      undefined,
      {
        clock: stalledClock(),
        deadlineMs: 5000,
        pause: () => Promise.resolve(),
      }
    );
    assert.equal(stalled.playlists.length, 1);
    assert.equal(stalled.playlists[0]?.deferred, true);
    const stored = parsePlaylistWork(await kv.get(workKey(slug)));
    assert.equal(stored?.matchedThrough, 0);
    assert.deepEqual(stored?.spotifyIds, []);
    assert.deepEqual(stored?.spotifyUnmatched, []);
    assert.equal(stored?.spotifyUnmatchedCount, 0);
    assert.equal(stored?.youtubeDone, false);
    assert.deepEqual(stored?.youtubeIds, []);
    assert.deepEqual(stored?.youtubeUnmatched, []);
    assert.equal(stored?.youtubeUnmatchedCount, 0);

    const inserted: string[] = [];
    globalThis.fetch = mirrorFetch(inserted);
    const resumed = await syncPlaylists(
      kv,
      credentials,
      1_700_000_000_000,
      undefined,
      {
        pause: () => Promise.resolve(),
      }
    );
    assert.equal(resumed.playlists[0]?.deferred, false);
    assert.equal(resumed.playlists[0]?.spotify.wrote, true);
    assert.equal(resumed.playlists[0]?.youtube.wrote, true);
    assert.deepEqual(inserted, ["vid-new"]);
  });

  it("keeps finished YouTube ids when Spotify matching must be retried", async () => {
    const { env, kv, slug } = await seedRetry(true);
    const credentials = syncCredentials(env);
    globalThis.fetch = (input) =>
      stubResponse(String(input), "GET", LIBRARY_ROUTES) ?? json({});

    const stalled = await syncPlaylists(
      kv,
      credentials,
      1_700_000_000_000,
      undefined,
      {
        clock: stalledClock(),
        deadlineMs: 5000,
        pause: () => Promise.resolve(),
      }
    );
    assert.equal(stalled.playlists.length, 1);
    const stored = parsePlaylistWork(await kv.get(workKey(slug)));
    assert.equal(stored?.matchedThrough, 0);
    assert.deepEqual(stored?.spotifyIds, []);
    assert.equal(stored?.spotifyUnmatchedCount, 0);
    assert.equal(stored?.youtubeDone, true);
    assert.deepEqual(stored?.youtubeIds, ["vid-1"]);
    assert.equal(stored?.youtubeUnmatched.length, 1);
    assert.equal(stored?.youtubeUnmatchedCount, 1);

    const urls: string[] = [];
    globalThis.fetch = recordingFetch(urls, SPOTIFY_ROUTES);
    const resumed = await syncPlaylists(
      kv,
      credentials,
      1_700_000_000_000,
      undefined,
      {
        pause: () => Promise.resolve(),
      }
    );
    assert.equal(resumed.playlists[0]?.deferred, false);
    assert.equal(resumed.playlists[0]?.spotify.wrote, true);
    assert.equal(resumed.playlists[0]?.youtube.wrote, false);
    assert.equal(
      urls.some((url) => url.includes("youtube/v3")),
      false
    );
    assert.equal(
      urls.some((url) => url.includes("api.spotify.com/v1/search")),
      true
    );
  });
});

describe("secretsMatch", () => {
  it("accepts the same secret and rejects a different one", async () => {
    assert.equal(await secretsMatch("playlist-admin", "playlist-admin"), true);
    assert.equal(await secretsMatch("nope", "playlist-admin"), false);
    assert.equal(await secretsMatch("", "playlist-admin"), false);
  });
});
