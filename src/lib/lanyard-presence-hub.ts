import { subscribeLanyardPresence } from "@/lib/lanyard-client";
import type { LanyardPresence } from "@/lib/lanyard-status";

type PresenceListener = (presence: LanyardPresence) => void;

const listeners = new Set<PresenceListener>();
let cleanup: (() => void) | null = null;
let lastPresence: LanyardPresence | null = null;
let activeUserId: string | null = null;
let lifecycleBound = false;

const publish = (presence: LanyardPresence): void => {
  lastPresence = presence;
  for (const listener of listeners) {
    listener(presence);
  }
};

const connect = (userId: string): void => {
  cleanup?.();
  activeUserId = userId;
  cleanup = subscribeLanyardPresence(userId, publish);
};

/** An open WebSocket makes the document ineligible for the back-forward cache. */
const releaseSocket = (): void => {
  cleanup?.();
  cleanup = null;
};

const onPageHide = (): void => {
  releaseSocket();
};

const onPageShow = (): void => {
  if (!activeUserId || listeners.size === 0 || cleanup) {
    return;
  }

  connect(activeUserId);
};

const bindPageLifecycle = (): void => {
  if (lifecycleBound || typeof window === "undefined") {
    return;
  }

  lifecycleBound = true;
  window.addEventListener("pagehide", onPageHide);
  window.addEventListener("pageshow", onPageShow);
};

export const watchLanyardPresence = (
  userId: string,
  listener: PresenceListener
): (() => void) => {
  bindPageLifecycle();
  listeners.add(listener);

  if (lastPresence) {
    listener(lastPresence);
  }

  if (!cleanup || activeUserId !== userId) {
    lastPresence = null;
    connect(userId);
  }

  return () => {
    listeners.delete(listener);

    if (listeners.size === 0) {
      releaseSocket();
      lastPresence = null;
      activeUserId = null;
    }
  };
};
