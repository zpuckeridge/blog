import { defineMiddleware } from "astro:middleware";

import {
  CDN_CACHE_CONTROL,
  currentAssetRevision,
  getEdgeCache,
  HTML_CACHE_CONTROL,
  htmlCacheKey,
  isEdgeCacheableHtml,
  isEdgeCacheablePath,
  moveCharsetFirst,
  waitUntilFromLocals,
  WORKER_HTML_CACHE_CONTROL,
} from "@/lib/html-cache";
import { htmlContentSecurityPolicy } from "@/lib/security-headers";
import { isProtectedVideoPath } from "@/lib/video-paths";

const REFERRER_POLICY = "strict-origin-when-cross-origin";

export const onRequest = defineMiddleware(async (context, next) => {
  const cache =
    import.meta.env.DEV || context.request.method !== "GET"
      ? null
      : getEdgeCache();
  const cacheKey = htmlCacheKey(context.request, currentAssetRevision());

  if (cache && isEdgeCacheablePath(context.url.pathname)) {
    const hit = await cache.match(cacheKey);
    if (hit) {
      const headers = new Headers(hit.headers);
      headers.set("Cache-Control", HTML_CACHE_CONTROL);
      headers.set("Cloudflare-CDN-Cache-Control", CDN_CACHE_CONTROL);
      headers.set("Referrer-Policy", REFERRER_POLICY);
      return new Response(hit.body, {
        headers,
        status: hit.status,
        statusText: hit.statusText,
      });
    }
  }

  // oxlint-disable-next-line node/callback-return -- async Astro middleware must await next()
  const response = await next();
  const headers = new Headers(response.headers);
  headers.set("Referrer-Policy", REFERRER_POLICY);

  const protectedPath = isProtectedVideoPath(context.url.pathname);
  if (protectedPath) {
    headers.set("Cache-Control", "private, no-store");
    headers.set("Vary", "Cookie");
  }

  const contentType = headers.get("content-type");
  const isHtml = (contentType ?? "").includes("text/html");
  if (!isHtml) {
    return new Response(response.body, {
      headers,
      status: response.status,
      statusText: response.statusText,
    });
  }

  headers.set(
    "Content-Security-Policy",
    htmlContentSecurityPolicy(import.meta.env.DEV)
  );
  headers.delete("content-length");

  const cacheable =
    !import.meta.env.DEV &&
    !protectedPath &&
    isEdgeCacheableHtml({
      contentType,
      hasSetCookie: headers.has("set-cookie"),
      method: context.request.method,
      pathname: context.url.pathname,
      status: response.status,
    });

  if (cacheable) {
    headers.set("Cache-Control", HTML_CACHE_CONTROL);
    headers.set("Cloudflare-CDN-Cache-Control", CDN_CACHE_CONTROL);
  }

  const outgoing = new Response(moveCharsetFirst(await response.text()), {
    headers,
    status: response.status,
    statusText: response.statusText,
  });

  if (cacheable && cache) {
    const waitUntil = waitUntilFromLocals(context.locals);
    if (waitUntil) {
      const stored = outgoing.clone();
      stored.headers.set("Cache-Control", WORKER_HTML_CACHE_CONTROL);
      stored.headers.delete("Cloudflare-CDN-Cache-Control");
      waitUntil(cache.put(cacheKey, stored));
    }
  }

  return outgoing;
});
