const CALENDAR_DAY = /^\d{4}-\d{2}-\d{2}$/u;

export interface ReadArticle {
  author: string;
  /** Publication day from Directus, YYYY-MM-DD. Not shown. */
  publishedOn: string | null;
  /** Brisbane calendar day the article was read, YYYY-MM-DD. */
  readOn: string;
  /** Same-day order from Directus. Lower is shown first. Not shown. */
  sort?: number;
  title: string;
  url: string;
}

export interface ReadArticleRow {
  author?: unknown;
  published_on?: unknown;
  read_on?: unknown;
  sort?: unknown;
  title?: unknown;
  url?: unknown;
}

const calendarDay = (value: unknown): string | null => {
  if (typeof value !== "string") {
    return null;
  }

  const day = value.slice(0, 10);
  return CALENDAR_DAY.test(day) ? day : null;
};

const requiredText = (value: unknown): string | null => {
  if (typeof value !== "string" || value.trim().length === 0) {
    return null;
  }

  return value;
};

export const mapReadArticle = (row: ReadArticleRow): ReadArticle | null => {
  const readOn = calendarDay(row.read_on);
  const title = requiredText(row.title);
  const url = requiredText(row.url);
  const author = requiredText(row.author);
  if (!readOn || !title || !url || !author) {
    return null;
  }

  const article: ReadArticle = {
    author,
    publishedOn: calendarDay(row.published_on),
    readOn,
    title,
    url,
  };
  if (typeof row.sort === "number") {
    article.sort = row.sort;
  }

  return article;
};

export const isReadOnDate = (value: string): boolean =>
  CALENDAR_DAY.test(value);

/**
 * Newest read day first. On the same day, the lower Directus sort comes first.
 * Rows without a sort keep their existing relative order.
 */
export const articlesNewestFirst = (
  articles: readonly ReadArticle[]
): ReadArticle[] =>
  articles.toSorted((left, right) => {
    const byDay = right.readOn.localeCompare(left.readOn);
    if (byDay !== 0) {
      return byDay;
    }

    if (left.sort === undefined || right.sort === undefined) {
      return 0;
    }

    return left.sort - right.sort;
  });

export const READ_ARTICLE_FIELDS = [
  "id",
  "status",
  "date_created",
  "date_updated",
  "title",
  "url",
  "author",
  "read_on",
  "published_on",
  "sort",
] as const;

export const readArticlesQuery = {
  fields: [...READ_ARTICLE_FIELDS],
  filter: {
    status: {
      _eq: "published" as const,
    },
  },
  sort: ["-read_on", "sort"],
};

export const readArticlesFromRows = (
  rows: readonly ReadArticleRow[]
): ReadArticle[] =>
  rows
    .map((row) => mapReadArticle(row))
    .filter((article): article is ReadArticle => article !== null);

export const readArticleHost = (url: string): string => {
  try {
    const { host } = new URL(url);
    return host.startsWith("www.") ? host.slice(4) : host;
  } catch {
    return url;
  }
};
