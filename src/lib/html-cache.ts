import { isProtectedVideoPath } from "@/lib/video-paths";

/**
 * Browser-facing freshness for HTML.
 *
 * `private, no-cache` revalidates on a normal load, so a deploy cannot show
 * HTML that points at a deleted stylesheet, and shared caches must not store
 * the document. It still allows the back-forward cache. `no-store` does not:
 * combined with the home page's Lanyard socket and status fetches, Chrome
 * reloads `/` from scratch on the way back.
 *
 * Do not put `s-maxage` here. That is what the CDN actually stores, and a
 * no-store CDN header does not override it. The Cache API copy uses
 * {@link WORKER_HTML_CACHE_CONTROL} and is keyed by asset revision.
 */
export const HTML_CACHE_CONTROL = "private, no-cache";

export const CDN_CACHE_CONTROL = "no-store";

/** Freshness for `caches.default` only. Never send this to the browser or CDN. */
export const WORKER_HTML_CACHE_CONTROL = "public, s-maxage=3600";

declare const __ASSET_REVISION__: string | undefined;

/** Changes on every production build. Dev and tests have no baked revision. */
export const currentAssetRevision = (): string =>
  typeof __ASSET_REVISION__ === "string" && __ASSET_REVISION__.length > 0
    ? __ASSET_REVISION__
    : "dev";

/** Worker cache key. The visitor-facing URL stays unchanged. */
export const htmlCacheKey = (request: Request, revision: string): Request => {
  const url = new URL(request.url);
  url.searchParams.set("__asset", revision);
  return new Request(url, { method: "GET" });
};

const CHARSET_TAG = /<meta\b[^>]*\bcharset\s*=\s*["']?utf-8["']?[^>]*>/giu;

export const isEdgeCacheablePath = (pathname: string): boolean => {
  if (isProtectedVideoPath(pathname)) {
    return false;
  }

  if (pathname === "/api" || pathname.startsWith("/api/")) {
    return false;
  }

  // Listening history and the activity rhythms are read from KV on each request.
  if (pathname === "/music" || pathname === "/activity") {
    return false;
  }

  if (pathname === "/img" || pathname.startsWith("/img/")) {
    return false;
  }

  return true;
};

export const isEdgeCacheableHtml = ({
  contentType,
  hasSetCookie,
  method,
  pathname,
  status,
}: {
  contentType: string | null;
  hasSetCookie: boolean;
  method: string;
  pathname: string;
  status: number;
}): boolean => {
  if (method !== "GET" && method !== "HEAD") {
    return false;
  }
  if (!isEdgeCacheablePath(pathname)) {
    return false;
  }
  if (status !== 200) {
    return false;
  }
  if (hasSetCookie) {
    return false;
  }
  return (contentType ?? "").includes("text/html");
};

/** Put `<meta charset>` immediately after `<head>`, ahead of any injected tags. */
export const moveCharsetFirst = (html: string): string => {
  if (!/<head\b/iu.test(html)) {
    return html;
  }

  const without = html.replaceAll(CHARSET_TAG, "");
  return without.replace(
    /<head\b(?<attrs>[^>]*)>/iu,
    '<head$<attrs>><meta charset="utf-8">'
  );
};

export const getEdgeCache = (): Cache | null =>
  typeof caches !== "undefined" && "default" in caches
    ? (caches as unknown as { default: Cache }).default
    : null;

export const waitUntilFromLocals = (
  locals: unknown
): ((promise: Promise<unknown>) => void) | undefined => {
  if (!locals || typeof locals !== "object" || !("cfContext" in locals)) {
    return undefined;
  }

  const context = locals.cfContext;
  if (!context || typeof context !== "object" || !("waitUntil" in context)) {
    return undefined;
  }

  const { waitUntil } = context as {
    waitUntil?: (promise: Promise<unknown>) => void;
  };
  return typeof waitUntil === "function" ? waitUntil.bind(context) : undefined;
};
