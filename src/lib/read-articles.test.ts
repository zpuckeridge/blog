import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  articlesNewestFirst,
  isReadOnDate,
  readArticleHost,
  readArticles,
} from "./read-articles.ts";

describe("readArticles", () => {
  it("keeps the log newest first", () => {
    assert.deepEqual(
      readArticles.map((article) => [article.readOn, article.url]),
      [
        [
          "2026-12-04",
          "https://www.piratewires.com/p/meet-palantirs-head-of-vibes-focus-566",
        ],
        [
          "2026-12-04",
          "https://www.piratewires.com/p/inside-peter-thiels-nashville-antichrist",
        ],
        [
          "2026-12-04",
          "https://willllliam.com/blog/aching-for-something-more/",
        ],
        ["2026-12-04", "https://blog.samaltman.com/2279512"],
        ["2026-12-01", "https://screen-relay.dev/docs"],
        ["2026-09-30", "https://www.a16z.news/p/state-of-markets-ii"],
        ["2026-09-10", "https://typesafe.ai/blog/bitterest-lesson"],
        ["2026-08-31", "https://how.complexsystems.fail/"],
        ["2026-03-30", "https://vercel.com/blog/agent-responsibly"],
        ["2026-03-24", "https://linear.app/next"],
        ["2026-02-27", "https://ndstudio.gov/posts/accessibility-matters"],
        ["2026-02-03", "https://leerob.com/agents"],
      ]
    );
  });

  it("keeps https urls, titles, authors, and calendar days", () => {
    const urls = new Set<string>();
    for (const article of readArticles) {
      assert.equal(urls.has(article.url), false);
      urls.add(article.url);
      assert.equal(article.url.startsWith("https://"), true);
      assert.equal(article.title.trim().length > 0, true);
      assert.equal(article.author.trim().length > 0, true);
      assert.equal(isReadOnDate(article.readOn), true);
      assert.equal(Number.isNaN(Date.parse(article.readOn)), false);
    }
  });

  it("sorts newer days ahead of earlier ones and keeps same-day file order", () => {
    const sorted = articlesNewestFirst([
      {
        author: "Earlier",
        readOn: "2026-12-03",
        title: "Yesterday",
        url: "https://example.com/yesterday",
      },
      ...readArticles,
      {
        author: "Later",
        readOn: "2026-12-05",
        title: "Tomorrow",
        url: "https://example.com/tomorrow",
      },
    ]);

    assert.deepEqual(
      sorted.map((article) => article.title),
      [
        "Tomorrow",
        "Meet Palantir’s Head of Vibes: ‘Focus On the People Who Love You’",
        "Inside Peter Thiel’s Nashville Antichrist Lectures",
        "Aching for Something More",
        "Here is a photo of my family",
        "Yesterday",
        "screen-relay documentation",
        "State of Markets II",
        "The Bitterest Lesson",
        "How Complex Systems Fail",
        "Agent responsibly",
        "Issue tracking is dead",
        "Accessibility Matters",
        "Coding Agents & Complexity Budgets",
      ]
    );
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
});
