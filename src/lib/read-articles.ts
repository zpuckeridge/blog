export interface ReadArticle {
  author: string;
  /** Brisbane calendar day the article was read, YYYY-MM-DD. */
  readOn: string;
  title: string;
  url: string;
}

/**
 * Articles I've read. Newest first.
 * On the same day, earlier rows are shown first.
 */
export const readArticles: readonly ReadArticle[] = [
  {
    author: "Blake Dodge",
    readOn: "2026-12-04",
    title: "Meet Palantir’s Head of Vibes: ‘Focus On the People Who Love You’",
    url: "https://www.piratewires.com/p/meet-palantirs-head-of-vibes-focus-566",
  },
  {
    author: "G. B. Rango",
    readOn: "2026-12-04",
    title: "Inside Peter Thiel’s Nashville Antichrist Lectures",
    url: "https://www.piratewires.com/p/inside-peter-thiels-nashville-antichrist",
  },
  {
    author: "willllliam",
    readOn: "2026-12-04",
    title: "Aching for Something More",
    url: "https://willllliam.com/blog/aching-for-something-more/",
  },
  {
    author: "Sam Altman",
    readOn: "2026-12-04",
    title: "Here is a photo of my family",
    url: "https://blog.samaltman.com/2279512",
  },
  {
    author: "screen-relay",
    readOn: "2026-12-01",
    title: "screen-relay documentation",
    url: "https://screen-relay.dev/docs",
  },
  {
    author: "David George",
    readOn: "2026-09-30",
    title: "State of Markets II",
    url: "https://www.a16z.news/p/state-of-markets-ii",
  },
  {
    author: "TypeSafe",
    readOn: "2026-09-10",
    title: "The Bitterest Lesson",
    url: "https://typesafe.ai/blog/bitterest-lesson",
  },
  {
    author: "Richard I. Cook",
    readOn: "2026-08-31",
    title: "How Complex Systems Fail",
    url: "https://how.complexsystems.fail/",
  },
  {
    author: "Matthew Binshtok",
    readOn: "2026-03-30",
    title: "Agent responsibly",
    url: "https://vercel.com/blog/agent-responsibly",
  },
  {
    author: "Karri Saarinen",
    readOn: "2026-03-24",
    title: "Issue tracking is dead",
    url: "https://linear.app/next",
  },
  {
    author: "Edward Coristine",
    readOn: "2026-02-27",
    title: "Accessibility Matters",
    url: "https://ndstudio.gov/posts/accessibility-matters",
  },
  {
    author: "Lee Robinson",
    readOn: "2026-02-03",
    title: "Coding Agents & Complexity Budgets",
    url: "https://leerob.com/agents",
  },
];

const READ_ON_PATTERN = /^\d{4}-\d{2}-\d{2}$/u;

export const isReadOnDate = (value: string): boolean =>
  READ_ON_PATTERN.test(value);

export const articlesNewestFirst = (
  articles: readonly ReadArticle[]
): ReadArticle[] =>
  articles.toSorted((left, right) => right.readOn.localeCompare(left.readOn));

export const readArticleHost = (url: string): string => {
  try {
    const { host } = new URL(url);
    return host.startsWith("www.") ? host.slice(4) : host;
  } catch {
    return url;
  }
};
