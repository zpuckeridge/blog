import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import {
  articlesNewestFirst,
  isReadOnDate,
  mapReadArticle,
  readArticleHost,
} from "./read-articles.ts";
import type { ReadArticle, ReadArticleRow } from "./read-articles.ts";

mock.module("cloudflare:workers", () => ({
  env: {
    DIRECTUS_TOKEN: "test-token",
  },
}));

const originalFetch = globalThis.fetch;

const loadDirectusContent = () => {
  process.env.DIRECTUS_TOKEN = "test-token";
  process.env.DIRECTUS_URL = "https://directus.obambulo.studio";
  return import("./directus-content.ts");
};

let directusFetch: typeof fetch = globalThis.fetch;

const article = (
  title: string,
  readOn: string,
  url: string,
  sort?: number
): ReadArticle => ({
  author: "Author",
  publishedOn: null,
  readOn,
  title,
  url,
  ...(sort === undefined ? {} : { sort }),
});

const publishedRows = (): ReadArticleRow[] => [
  {
    author: "Blake Dodge",
    published_on: "2026-07-16",
    read_on: "2026-12-04",
    sort: 0,
    title: "Meet Palantir’s Head of Vibes: ‘Focus On the People Who Love You’",
    url: "https://www.piratewires.com/p/meet-palantirs-head-of-vibes-focus-566",
  },
  {
    author: "G. B. Rango",
    published_on: "2026-10-25",
    read_on: "2026-12-04",
    sort: 1,
    title: "Inside Peter Thiel’s Nashville Antichrist Lectures",
    url: "https://www.piratewires.com/p/inside-peter-thiels-nashville-antichrist",
  },
  {
    author: "willllliam",
    published_on: null,
    read_on: "2026-12-04",
    sort: 2,
    title: "Aching for Something More",
    url: "https://willllliam.com/blog/aching-for-something-more/",
  },
  {
    author: "Sam Altman",
    published_on: null,
    read_on: "2026-12-04",
    sort: 3,
    title: "Here is a photo of my family",
    url: "https://blog.samaltman.com/2279512",
  },
  {
    author: "screen-relay",
    published_on: null,
    read_on: "2026-12-01",
    sort: 4,
    title: "screen-relay documentation",
    url: "https://screen-relay.dev/docs",
  },
  {
    author: "David George",
    published_on: null,
    read_on: "2026-09-30",
    sort: 5,
    title: "State of Markets II",
    url: "https://www.a16z.news/p/state-of-markets-ii",
  },
  {
    author: "TypeSafe",
    published_on: null,
    read_on: "2026-09-10",
    sort: 6,
    title: "The Bitterest Lesson",
    url: "https://typesafe.ai/blog/bitterest-lesson",
  },
  {
    author: "Richard I. Cook",
    published_on: null,
    read_on: "2026-08-31",
    sort: 7,
    title: "How Complex Systems Fail",
    url: "https://how.complexsystems.fail/",
  },
  {
    author: "Matthew Binshtok",
    published_on: null,
    read_on: "2026-03-30",
    sort: 8,
    title: "Agent responsibly",
    url: "https://vercel.com/blog/agent-responsibly",
  },
  {
    author: "Karri Saarinen",
    published_on: null,
    read_on: "2026-03-24",
    sort: 9,
    title: "Issue tracking is dead",
    url: "https://linear.app/next",
  },
  {
    author: "Edward Coristine",
    published_on: null,
    read_on: "2026-02-27",
    sort: 10,
    title: "Accessibility Matters",
    url: "https://ndstudio.gov/posts/accessibility-matters",
  },
  {
    author: "Lee Robinson",
    published_on: null,
    read_on: "2026-02-03",
    sort: 11,
    title: "Coding Agents & Complexity Budgets",
    url: "https://leerob.com/agents",
  },
];

const titlesInMainOrder = publishedRows().map((row) => row.title);

const clearReadArticlesCache = () => {
  const cache = (globalThis as { __blogContentCache?: Map<string, unknown> })
    .__blogContentCache;
  cache?.delete("read-articles");
};

describe("read articles", () => {
  afterEach(() => {
    globalThis.fetch = originalFetch;
    clearReadArticlesCache();
  });

  it("maps read_on to readOn and keeps published_on", () => {
    const mapped = mapReadArticle({
      author: "Blake Dodge",
      published_on: "2026-07-16T14:06:02.038Z",
      read_on: "2026-12-04",
      sort: 0,
      title:
        "Meet Palantir’s Head of Vibes: ‘Focus On the People Who Love You’",
      url: "https://www.piratewires.com/p/meet-palantirs-head-of-vibes-focus-566",
    });

    assert.deepEqual(mapped, {
      author: "Blake Dodge",
      publishedOn: "2026-07-16",
      readOn: "2026-12-04",
      sort: 0,
      title:
        "Meet Palantir’s Head of Vibes: ‘Focus On the People Who Love You’",
      url: "https://www.piratewires.com/p/meet-palantirs-head-of-vibes-focus-566",
    });
    assert.equal(
      mapReadArticle({
        author: "G. B. Rango",
        published_on: null,
        read_on: "2026-12-04",
        sort: 1,
        title: "Inside Peter Thiel’s Nashville Antichrist Lectures",
        url: "https://www.piratewires.com/p/inside-peter-thiels-nashville-antichrist",
      })?.publishedOn,
      null
    );
    assert.equal(mapReadArticle({ title: "Missing day" }), null);
  });

  it("sorts newer days first and keeps same-day order when sort is missing", () => {
    const sorted = articlesNewestFirst([
      article("Yesterday", "2026-12-03", "https://example.com/yesterday"),
      article("First", "2026-12-04", "https://example.com/first"),
      article("Second", "2026-12-04", "https://example.com/second"),
      article("Tomorrow", "2026-12-05", "https://example.com/tomorrow"),
    ]);

    assert.deepEqual(
      sorted.map((item) => item.title),
      ["Tomorrow", "First", "Second", "Yesterday"]
    );
  });

  it("uses Directus sort to order the same day", () => {
    const mapped = publishedRows()
      .toReversed()
      .map((row) => mapReadArticle(row))
      .filter((item): item is ReadArticle => item !== null);
    const sorted = articlesNewestFirst(mapped);

    assert.deepEqual(
      sorted.map((item) => item.title),
      titlesInMainOrder
    );
    assert.equal(sorted.length, 12);
    for (const item of sorted) {
      assert.equal(item.url.startsWith("https://"), true);
      assert.equal(isReadOnDate(item.readOn), true);
    }
  });

  it("shows the site host without a leading www", () => {
    assert.equal(
      readArticleHost("https://willllliam.com/blog/aching-for-something-more/"),
      "willllliam.com"
    );
    assert.equal(
      readArticleHost("https://www.example.com/post"),
      "example.com"
    );
    assert.equal(readArticleHost("not a url"), "not a url");
  });

  it("loads published rows from Directus, newest read day first", async () => {
    const urls: string[] = [];
    directusFetch = (input, init) => {
      urls.push(String(input));
      const headers = new Headers(init?.headers);
      assert.equal(headers.get("Authorization"), "Bearer test-token");
      return Promise.resolve(Response.json({ data: publishedRows() }));
    };
    globalThis.fetch = (input, init) => directusFetch(input, init);
    clearReadArticlesCache();

    const { getReadArticles } = await loadDirectusContent();
    const articles = await getReadArticles();

    assert.equal(urls.length, 1);
    const requestUrl = new URL(urls[0] ?? "");
    assert.equal(requestUrl.pathname, "/items/read_articles");
    assert.equal(
      requestUrl.searchParams.get("filter"),
      JSON.stringify({ status: { _eq: "published" } })
    );
    assert.equal(requestUrl.searchParams.get("sort"), "-read_on,sort");
    assert.deepEqual(
      articles.map((item) => item.title),
      titlesInMainOrder
    );
    assert.equal(articles[0]?.publishedOn, "2026-07-16");
    assert.equal(articles[1]?.publishedOn, "2026-10-25");
    assert.equal(articles[2]?.publishedOn, null);

    directusFetch = () => Promise.reject(new Error("directus down"));
    clearReadArticlesCache();
    const failed = await getReadArticles();
    assert.deepEqual(failed, []);

    delete process.env.DIRECTUS_TOKEN;
    delete process.env.DIRECTUS_URL;
  });
});
