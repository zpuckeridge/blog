import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { pagesWhere, sitePages } from "./public-pages.ts";

describe("site pages", () => {
  it("lists activity in the sitemap and keeps the video gate out", () => {
    const sitemap = new Set(pagesWhere("sitemap").map((page) => page.href));
    assert.equal(sitemap.has("/activity"), true);
    assert.equal(sitemap.has("/videos"), false);
    assert.equal(sitemap.has("/video/"), false);
  });

  it("fits menu pages on keys 1–9, with colophon instead of a separate imprint", () => {
    const menu = pagesWhere("menu");
    assert.equal(menu.length, 9);
    assert.equal(menu.at(-1)?.href, "/colophon");
    assert.equal(
      menu.some((page) => page.href === "/imprint"),
      false
    );
  });

  it("puts every unlocked menu page in the sitemap", () => {
    const sitemap = new Set(pagesWhere("sitemap").map((page) => page.href));
    for (const page of sitePages) {
      if (page.menu && !page.locked) {
        assert.equal(sitemap.has(page.href), true, page.href);
      }
    }
  });
});
