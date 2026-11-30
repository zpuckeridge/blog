import { parseCursorUsageSnapshot } from "@/lib/cursor-usage-snapshot";
import type { CursorUsageSnapshot } from "@/lib/cursor-usage-snapshot";
import { workersEnv } from "@/lib/workers-env";

export type { CursorUsageSnapshot } from "@/lib/cursor-usage-snapshot";
export { parseCursorUsageSnapshot } from "@/lib/cursor-usage-snapshot";

/**
 * Optional Cursor / AI token usage snapshot in `LOCATION_KV`.
 *
 * Write via Wrangler or a private webhook, for example:
 * `wrangler kv key put --namespace-id=… cursor:usage:v1 '{"totalTokens":1200000,"todayTokens":42000}'`
 *
 * There is no built-in Cursor billing API in this repo; totals must be pushed from
 * an external exporter (Cursor dashboard export, usage script, etc.).
 */
export const CURSOR_USAGE_KV_KEY = "cursor:usage:v1";

export const readCursorUsageSnapshot =
  async (): Promise<CursorUsageSnapshot | null> => {
    const kv = workersEnv.LOCATION_KV;
    if (!kv) {
      return null;
    }

    const raw = await kv.get(CURSOR_USAGE_KV_KEY);
    return parseCursorUsageSnapshot(raw);
  };
