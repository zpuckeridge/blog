import { setTimeout as delay } from "node:timers/promises";

const namedError = (name: string, message: string): Error => {
  const error = new Error(message);
  error.name = name;
  return error;
};

/** Thrown when a run stops so the next cron can continue the same playlist. */
export const syncBudgetError = (): Error =>
  namedError(
    "SyncBudgetError",
    "The sync stopped because the time budget ran out."
  );

/** Thrown when another run has taken the lock. */
export const syncLockLostError = (): Error =>
  namedError(
    "SyncLockLostError",
    "The sync lock was lost before this playlist finished."
  );

export const isSyncBudgetError = (error: unknown): error is Error =>
  error instanceof Error && error.name === "SyncBudgetError";

export const isSyncLockLostError = (error: unknown): error is Error =>
  error instanceof Error && error.name === "SyncLockLostError";

export const pauseFor = (ms: number): Promise<void> => delay(ms);
