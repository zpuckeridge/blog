import {
  formatActivityClientLabel,
  hashActivityVisitorKey,
} from "@/lib/activity-client";
import { createActivityEvent, pruneActivityEvents } from "@/lib/activity-feed";
import type { ActivityCaptureInput, ActivityEvent } from "@/lib/activity-feed";
import { createDevActivitySeedEvents } from "@/lib/activity-feed-dev-seed";
import type {
  ActivityFeedStoreNamespace,
  ActivityFeedStoreRpc,
} from "@/lib/activity-feed-store";

const devKvStore = new Map<string, string>();

const createDevKv = (): NonNullable<Cloudflare.Env["LOCATION_KV"]> => ({
  delete: (key) => {
    devKvStore.delete(key);
    return Promise.resolve();
  },
  get: (key) => Promise.resolve(devKvStore.get(key) ?? null),
  put: (key, value) => {
    devKvStore.set(key, value);
    return Promise.resolve();
  },
});

const devActivityEvents: ActivityEvent[] = createDevActivitySeedEvents();

const devActivityStore: ActivityFeedStoreRpc = {
  append: async (
    input: ActivityCaptureInput,
    id: string,
    visitorId?: string | null,
    userAgent?: string | null
  ) => {
    const event = createActivityEvent(input, id);
    if (!event) {
      return null;
    }
    const visitorKey = await hashActivityVisitorKey(
      visitorId ?? input.visitorId,
      userAgent
    );
    if (!visitorKey) {
      return null;
    }
    const storedEvent: ActivityEvent = {
      ...event,
      clientLabel: formatActivityClientLabel(userAgent),
      visitorKey,
    };
    const existing = devActivityEvents.findIndex(
      (existingEvent) => existingEvent.id === id
    );
    if (existing === -1) {
      devActivityEvents.unshift(storedEvent);
    } else {
      devActivityEvents[existing] = storedEvent;
    }
    devActivityEvents.splice(
      0,
      devActivityEvents.length,
      ...pruneActivityEvents(devActivityEvents)
    );
    return storedEvent;
  },
  list: () => {
    if (devActivityEvents.length === 0) {
      devActivityEvents.push(...createDevActivitySeedEvents());
    }
    return Promise.resolve(pruneActivityEvents(devActivityEvents));
  },
};

const devActivityStoreNamespace: ActivityFeedStoreNamespace = {
  getByName: (_name: string) => devActivityStore,
};

export const env: Cloudflare.Env = {
  ACTIVITY_FEED_STORE: devActivityStoreNamespace,
  DIRECTUS_TOKEN: import.meta.env.DIRECTUS_TOKEN ?? process.env.DIRECTUS_TOKEN,
  GITHUB_TOKEN: import.meta.env.GITHUB_TOKEN ?? process.env.GITHUB_TOKEN,
  LOCATION_KV: createDevKv(),
  LOCATION_WEBHOOK_SECRET:
    import.meta.env.LOCATION_WEBHOOK_SECRET ??
    process.env.LOCATION_WEBHOOK_SECRET,
  RHYTHMS_WEBHOOK_SECRET:
    import.meta.env.RHYTHMS_WEBHOOK_SECRET ??
    process.env.RHYTHMS_WEBHOOK_SECRET,
  LOOPS_API_KEY: import.meta.env.LOOPS_API_KEY ?? process.env.LOOPS_API_KEY,
  VIDEO_PASSWORD: import.meta.env.VIDEO_PASSWORD ?? process.env.VIDEO_PASSWORD,
  APPLE_MUSIC_TEAM_ID:
    import.meta.env.APPLE_MUSIC_TEAM_ID ?? process.env.APPLE_MUSIC_TEAM_ID,
  APPLE_MUSIC_KEY_ID:
    import.meta.env.APPLE_MUSIC_KEY_ID ?? process.env.APPLE_MUSIC_KEY_ID,
  APPLE_MUSIC_PRIVATE_KEY:
    import.meta.env.APPLE_MUSIC_PRIVATE_KEY ??
    process.env.APPLE_MUSIC_PRIVATE_KEY,
  APPLE_MUSIC_USER_TOKEN:
    import.meta.env.APPLE_MUSIC_USER_TOKEN ??
    process.env.APPLE_MUSIC_USER_TOKEN,
  SPOTIFY_CLIENT_ID:
    import.meta.env.SPOTIFY_CLIENT_ID ?? process.env.SPOTIFY_CLIENT_ID,
  SPOTIFY_CLIENT_SECRET:
    import.meta.env.SPOTIFY_CLIENT_SECRET ?? process.env.SPOTIFY_CLIENT_SECRET,
  GOOGLE_CLIENT_ID:
    import.meta.env.GOOGLE_CLIENT_ID ?? process.env.GOOGLE_CLIENT_ID,
  GOOGLE_CLIENT_SECRET:
    import.meta.env.GOOGLE_CLIENT_SECRET ?? process.env.GOOGLE_CLIENT_SECRET,
  PLAYLIST_SYNC_ADMIN_SECRET:
    import.meta.env.PLAYLIST_SYNC_ADMIN_SECRET ??
    process.env.PLAYLIST_SYNC_ADMIN_SECRET,
};
