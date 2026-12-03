import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  CDN_CACHE_CONTROL,
  currentAssetRevision,
  HTML_CACHE_CONTROL,
  htmlCacheKey,
  WORKER_HTML_CACHE_CONTROL,
  isEdgeCacheableHtml,
  isEdgeCacheablePath,
  moveCharsetFirst,
} from "./html-cache.ts";

describe("html cache policy", () => {
  it("does not let a shared cache keep HTML after the asset hash changes", () => {
    assert.equal(CDN_CACHE_CONTROL, "no-store");
    assert.equal(HTML_CACHE_CONTROL, "private, no-cache");
    assert.equal(HTML_CACHE_CONTROL.includes("no-store"), false);
    assert.equal(HTML_CACHE_CONTROL.includes("s-maxage"), false);
    assert.equal(WORKER_HTML_CACHE_CONTROL.includes("s-maxage=3600"), true);
    assert.equal(
      WORKER_HTML_CACHE_CONTROL.includes("stale-while-revalidate"),
      false
    );
  });

  it("keys the worker cache by asset revision without changing the request", () => {
    const request = new Request("https://zacchary.me/about?x=1");
    const first = htmlCacheKey(request, "rev-a");
    const second = htmlCacheKey(request, "rev-b");
    assert.equal(new URL(first.url).searchParams.get("__asset"), "rev-a");
    assert.equal(new URL(first.url).searchParams.get("x"), "1");
    assert.notEqual(first.url, second.url);
    assert.equal(new URL(request.url).searchParams.get("__asset"), null);
    assert.equal(currentAssetRevision(), "dev");
  });
});

describe("moveCharsetFirst", () => {
  it("moves charset ahead of the theme script", () => {
    const html = '<head><script>theme()</script><meta charset="utf-8"></head>';
    assert.equal(
      moveCharsetFirst(html),
      '<head><meta charset="utf-8"><script>theme()</script></head>'
    );
  });
});

describe("isEdgeCacheableHtml", () => {
  it("caches public HTML and skips APIs, images, and video", () => {
    assert.equal(isEdgeCacheablePath("/"), true);
    assert.equal(isEdgeCacheablePath("/timeline"), true);
    assert.equal(isEdgeCacheablePath("/api/subscribe"), false);
    assert.equal(isEdgeCacheablePath("/img/file"), false);
    assert.equal(isEdgeCacheablePath("/videos"), false);
    assert.equal(isEdgeCacheablePath("/music"), false);
    assert.equal(isEdgeCacheablePath("/activity"), false);
    assert.equal(
      isEdgeCacheableHtml({
        contentType: "text/html; charset=utf-8",
        hasSetCookie: false,
        method: "GET",
        pathname: "/",
        status: 200,
      }),
      true
    );
    assert.equal(
      isEdgeCacheableHtml({
        contentType: "text/html",
        hasSetCookie: true,
        method: "GET",
        pathname: "/",
        status: 200,
      }),
      false
    );
  });
});
