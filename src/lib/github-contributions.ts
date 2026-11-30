import { buildDayActivity } from "@/lib/contribution-day-activity";
import type {
  CommitDayInput,
  ContributionDayActivity,
  LineChangeInput,
} from "@/lib/contribution-day-activity";
import {
  brisbaneYearContributionBounds,
  contributionGraphBounds,
  repositoryCountFromCommitContributions,
} from "@/lib/contribution-summary";
import type { ContributionCollectionStats } from "@/lib/contribution-summary";
import { calendarYearInBrisbane } from "@/lib/format-in-brisbane";
import { workersEnv } from "@/lib/workers-env";

export interface ContributionDay {
  activity?: ContributionDayActivity;
  color: string;
  contributionCount: number;
  date: string;
}

interface GitHubGraphqlResponse {
  data?: {
    user?: {
      calendar?: {
        contributionCalendar: {
          weeks: {
            contributionDays: ContributionDay[];
          }[];
        };
      };
      activity?: {
        commitContributionsByRepository?: CommitRepository[];
        issueContributionsByRepository?: CommitRepository[];
        pullRequestContributionsByRepository?: CommitRepository[];
        pullRequestReviewContributionsByRepository?: CommitRepository[];
      };
      id?: string;
      yearStats?: {
        commitContributionsByRepository: CommitRepository[];
        issueContributionsByRepository?: CommitRepository[];
        pullRequestContributionsByRepository?: CommitRepository[];
        pullRequestReviewContributionsByRepository?: CommitRepository[];
        totalCommitContributions: number;
      };
    };
  };
  errors?: { message?: string }[];
}

interface CachedContributionResponse {
  contributions: ContributionDay[];
  expiresAt: number;
  version?: number;
  yearStats: ContributionCollectionStats | null;
}

export interface GitHubContributionsBundle {
  contributions: ContributionDay[];
  yearStats: ContributionCollectionStats | null;
}

export class GitHubContributionsError extends Error {
  resetTime?: string;
  status: number;

  constructor(message: string, status: number, resetTime?: string) {
    super(message);
    this.name = "GitHubContributionsError";
    this.status = status;
    this.resetTime = resetTime;
  }
}

export const GITHUB_USERNAME_REGEX =
  /^[A-Za-z\d](?:[A-Za-z\d-]{0,37}[A-Za-z\d])?$/u;
export const GITHUB_RESPONSE_HEADERS = {
  "Cache-Control":
    "public, max-age=300, s-maxage=1800, stale-while-revalidate=86400",
};

const GITHUB_CACHE_TTL_MS = 1000 * 60 * 30;
/** Bump when the cached payload shape changes so a hot process refetches. */
const GITHUB_CACHE_VERSION = 5;
const contributionCache =
  (
    globalThis as typeof globalThis & {
      __blogGitHubContributionCache?: Map<string, CachedContributionResponse>;
    }
  ).__blogGitHubContributionCache ??
  new Map<string, CachedContributionResponse>();

(
  globalThis as typeof globalThis & {
    __blogGitHubContributionCache?: Map<string, CachedContributionResponse>;
  }
).__blogGitHubContributionCache = contributionCache;

export const getGitHubToken = (): string | undefined =>
  workersEnv.GITHUB_TOKEN ??
  import.meta.env.GITHUB_TOKEN ??
  process.env.GITHUB_TOKEN;

export const getCachedGitHubContributionsBundle = (
  username: string
): GitHubContributionsBundle | null => {
  const cached = contributionCache.get(username.toLowerCase());
  if (
    !cached ||
    cached.expiresAt <= Date.now() ||
    cached.version !== GITHUB_CACHE_VERSION
  ) {
    return null;
  }

  return {
    contributions: cached.contributions,
    yearStats: cached.yearStats,
  };
};

const parseYearStats = (
  year: number,
  payload:
    | {
        commitContributionsByRepository?: CommitRepository[];
        totalCommitContributions?: number;
      }
    | undefined
): ContributionCollectionStats | null => {
  if (!payload || typeof payload.totalCommitContributions !== "number") {
    return null;
  }

  const counted = [];
  for (const entry of payload.commitContributionsByRepository ?? []) {
    const totalCount = entry.contributions?.totalCount;
    if (typeof totalCount === "number") {
      counted.push({ contributions: { totalCount } });
    }
  }

  return {
    repositoryCount: repositoryCountFromCommitContributions(counted),
    totalCommits: payload.totalCommitContributions,
    year,
  };
};

const GITHUB_GRAPHQL = "https://api.github.com/graphql";
const HISTORY_PAGE_SIZE = 100;
const HISTORY_PAGE_CAP = 6;
const OWNER_PATTERN = /^[A-Za-z\d](?:[A-Za-z\d-]{0,37}[A-Za-z\d])?$/u;
const REPOSITORY_PATTERN = /^[A-Za-z\d._-]+$/u;

interface GitHubGraphqlErrorResponse {
  errors?: { message?: string }[];
}

interface ContributionNode {
  commitCount?: number;
  id?: string;
  occurredAt?: string;
}

interface ContributionConnection {
  nodes?: (ContributionNode | null)[] | null;
  totalCount?: number;
}

interface CommitRepository {
  contributions?: ContributionConnection;
  earlier?: ContributionConnection;
  repository?: {
    name?: string;
    nameWithOwner?: string;
    owner?: { login?: string };
  };
}

interface HistoryNode {
  additions?: number;
  committedDate?: string;
  deletions?: number;
}

interface HistoryRepository {
  defaultBranchRef?: {
    target?: {
      history?: {
        nodes?: (HistoryNode | null)[] | null;
        pageInfo?: { endCursor?: string | null; hasNextPage?: boolean };
      };
    };
  } | null;
}

interface HistoryCursor {
  cursor: string | null;
  name: string;
  owner: string;
}

const githubHeaders = (token: string): HeadersInit => ({
  Authorization: `Bearer ${token}`,
  "Content-Type": "application/json",
  "User-Agent": "zacchary-me-blog",
});

const postGitHub = async <T>(
  token: string,
  query: string,
  variables: Record<string, unknown>
): Promise<T> => {
  const response = await fetch(GITHUB_GRAPHQL, {
    body: JSON.stringify({ query, variables }),
    headers: githubHeaders(token),
    method: "POST",
  });

  if (response.status === 401) {
    throw new GitHubContributionsError(
      "GitHub token is invalid or expired",
      401
    );
  }

  if (response.status === 403) {
    const rateLimitRemaining = response.headers.get("x-ratelimit-remaining");
    const rateLimitReset = response.headers.get("x-ratelimit-reset");

    if (rateLimitRemaining === "0") {
      const resetTime = rateLimitReset
        ? new Date(Math.trunc(Number(rateLimitReset)) * 1000).toISOString()
        : undefined;
      throw new GitHubContributionsError(
        "GitHub API rate limit exceeded",
        429,
        resetTime
      );
    }

    throw new GitHubContributionsError(
      "GitHub API access forbidden - check token permissions",
      403
    );
  }

  if (response.status === 404) {
    throw new GitHubContributionsError("GitHub user was not found", 404);
  }

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`GitHub API error: ${response.status} - ${errorText}`);
  }

  const data = (await response.json()) as T & GitHubGraphqlErrorResponse;
  const errorMessage = data.errors?.[0]?.message;
  if (errorMessage) {
    if (errorMessage.includes("Could not resolve to a User")) {
      throw new GitHubContributionsError("GitHub user was not found", 404);
    }

    throw new Error(`GitHub GraphQL error: ${errorMessage}`);
  }

  return data;
};

const eventsFromRepositories = (
  repositories: readonly CommitRepository[] | undefined,
  useCommitCount: boolean
): CommitDayInput[] => {
  const seen = new Set<string>();
  const events: CommitDayInput[] = [];

  for (const entry of repositories ?? []) {
    const repository = entry.repository?.nameWithOwner;
    if (!repository) {
      continue;
    }

    for (const connection of [entry.contributions, entry.earlier]) {
      for (const node of connection?.nodes ?? []) {
        if (!node?.occurredAt) {
          continue;
        }

        const commitCount = useCommitCount ? node.commitCount : 1;
        if (typeof commitCount !== "number") {
          continue;
        }

        const key = `${repository}|${node.id ?? node.occurredAt}|${commitCount}`;
        if (seen.has(key)) {
          continue;
        }

        seen.add(key);
        events.push({
          commitCount,
          occurredAt: node.occurredAt,
          repository,
        });
      }
    }
  }

  return events;
};

const repositoryRef = (
  repository: CommitRepository["repository"]
): HistoryCursor | null => {
  const owner = repository?.owner?.login ?? "";
  const name = repository?.name ?? "";
  if (!OWNER_PATTERN.test(owner) || !REPOSITORY_PATTERN.test(name)) {
    return null;
  }

  return { cursor: null, name, owner };
};

const lineChangesFromHistory = (
  nodes: readonly (HistoryNode | null)[] | null | undefined,
  lines: LineChangeInput[]
): void => {
  for (const node of nodes ?? []) {
    if (
      !node?.committedDate ||
      typeof node.additions !== "number" ||
      typeof node.deletions !== "number"
    ) {
      continue;
    }

    lines.push({
      additions: node.additions,
      committedDate: node.committedDate,
      deletions: node.deletions,
    });
  }
};

const fetchHistoryPage = async (
  token: string,
  userId: string,
  since: string,
  until: string,
  pending: readonly HistoryCursor[],
  lines: LineChangeInput[],
  page: number
): Promise<void> => {
  if (pending.length === 0) {
    return;
  }

  if (page >= HISTORY_PAGE_CAP) {
    throw new Error("GitHub commit history exceeded the page cap");
  }

  const cursorVariables: Record<string, unknown> = {
    id: userId,
    since,
    until,
  };
  const variableDefs = [
    "$id: ID!",
    "$since: GitTimestamp!",
    "$until: GitTimestamp!",
  ];
  const fields: string[] = [];

  for (const [index, repository] of pending.entries()) {
    cursorVariables[`o${index}`] = repository.owner;
    cursorVariables[`n${index}`] = repository.name;
    cursorVariables[`c${index}`] = repository.cursor;
    variableDefs.push(
      `$o${index}: String!`,
      `$n${index}: String!`,
      `$c${index}: String`
    );
    fields.push(`
        r${index}: repository(owner: $o${index}, name: $n${index}) {
          defaultBranchRef {
            target {
              ... on Commit {
                history(first: ${HISTORY_PAGE_SIZE}, after: $c${index}, since: $since, until: $until, author: { id: $id }) {
                  pageInfo { hasNextPage endCursor }
                  nodes { committedDate additions deletions }
                }
              }
            }
          }
        }
      `);
  }

  const data = await postGitHub<{
    data?: Record<string, HistoryRepository | null>;
  }>(
    token,
    `query(${variableDefs.join(", ")}) { ${fields.join("\n")} }`,
    cursorVariables
  );

  const next: HistoryCursor[] = [];
  for (const [index, repository] of pending.entries()) {
    const history = data.data?.[`r${index}`]?.defaultBranchRef?.target?.history;
    lineChangesFromHistory(history?.nodes, lines);
    if (history?.pageInfo?.hasNextPage && history.pageInfo.endCursor) {
      next.push({ ...repository, cursor: history.pageInfo.endCursor });
    }
  }

  await fetchHistoryPage(token, userId, since, until, next, lines, page + 1);
};

const fetchLineChanges = async (
  token: string,
  userId: string,
  since: string,
  until: string,
  repositories: readonly HistoryCursor[]
): Promise<LineChangeInput[]> => {
  const lines: LineChangeInput[] = [];
  await fetchHistoryPage(token, userId, since, until, repositories, lines, 0);
  return lines;
};

const attachDayActivity = async (
  token: string,
  from: string,
  to: string,
  userId: string | undefined,
  stats:
    | {
        commitContributionsByRepository?: CommitRepository[];
        issueContributionsByRepository?: CommitRepository[];
        pullRequestContributionsByRepository?: CommitRepository[];
        pullRequestReviewContributionsByRepository?: CommitRepository[];
      }
    | undefined,
  contributions: ContributionDay[]
): Promise<void> => {
  const repositories = stats?.commitContributionsByRepository;
  const historyRepos: HistoryCursor[] = [];
  for (const entry of repositories ?? []) {
    const ref = repositoryRef(entry.repository);
    if (ref) {
      historyRepos.push(ref);
    }
  }

  let linesKnown = true;
  let lines: LineChangeInput[] = [];
  if (userId && historyRepos.length > 0) {
    try {
      lines = await fetchLineChanges(token, userId, from, to, historyRepos);
    } catch (error) {
      linesKnown = false;
      console.error(
        "GitHub line history failed",
        error instanceof Error ? error.message : "unknown"
      );
    }
  }

  const activity = buildDayActivity(
    eventsFromRepositories(repositories, true),
    eventsFromRepositories(stats?.issueContributionsByRepository, false),
    eventsFromRepositories(stats?.pullRequestContributionsByRepository, false),
    eventsFromRepositories(
      stats?.pullRequestReviewContributionsByRepository,
      false
    ),
    lines,
    linesKnown
  );
  const empty = {
    commits: 0,
    issues: 0,
    linesAdded: linesKnown ? 0 : null,
    linesRemoved: linesKnown ? 0 : null,
    pullRequests: 0,
    repositories: 0,
    reviews: 0,
  };
  for (const day of contributions) {
    day.activity = activity.get(day.date) ?? { ...empty };
  }
};

export const fetchGitHubContributions = async (
  token: string,
  username: string
): Promise<GitHubContributionsBundle> => {
  const year = calendarYearInBrisbane();
  const { from, to } = brisbaneYearContributionBounds(year);
  const graph = contributionGraphBounds();
  const data = await postGitHub<GitHubGraphqlResponse>(
    token,
    `
      query($username: String!, $from: DateTime!, $to: DateTime!, $graphFrom: DateTime!, $graphTo: DateTime!) {
        user(login: $username) {
          id
          calendar: contributionsCollection {
            contributionCalendar {
              weeks {
                contributionDays {
                  date
                  contributionCount
                  color
                }
              }
            }
          }
          activity: contributionsCollection(from: $graphFrom, to: $graphTo) {
            commitContributionsByRepository(maxRepositories: 100) {
              repository { nameWithOwner owner { login } name }
              contributions(first: 100) {
                totalCount
                nodes { id occurredAt commitCount }
              }
              earlier: contributions(last: 100) {
                nodes { id occurredAt commitCount }
              }
            }
            issueContributionsByRepository(maxRepositories: 100) {
              repository { nameWithOwner }
              contributions(first: 100) { nodes { id occurredAt } }
              earlier: contributions(last: 100) { nodes { id occurredAt } }
            }
            pullRequestContributionsByRepository(maxRepositories: 100) {
              repository { nameWithOwner }
              contributions(first: 100) { nodes { id occurredAt } }
              earlier: contributions(last: 100) { nodes { id occurredAt } }
            }
            pullRequestReviewContributionsByRepository(maxRepositories: 100) {
              repository { nameWithOwner }
              contributions(first: 100) { nodes { id occurredAt } }
              earlier: contributions(last: 100) { nodes { id occurredAt } }
            }
          }
          yearStats: contributionsCollection(from: $from, to: $to) {
            totalCommitContributions
            commitContributionsByRepository(maxRepositories: 100) {
              contributions { totalCount }
            }
          }
        }
      }
    `,
    {
      from,
      graphFrom: graph.from,
      graphTo: graph.to,
      to,
      username,
    }
  );

  if (!data.data?.user) {
    throw new GitHubContributionsError("GitHub user was not found", 404);
  }

  const weeks = data.data.user.calendar?.contributionCalendar.weeks ?? [];
  const twelveMonthsAgo = new Date();
  twelveMonthsAgo.setMonth(twelveMonthsAgo.getMonth() - 12);
  const contributions: ContributionDay[] = [];
  for (const week of weeks) {
    for (const day of week.contributionDays) {
      if (new Date(day.date) >= twelveMonthsAgo) {
        contributions.push({
          color: day.color,
          contributionCount: day.contributionCount,
          date: day.date,
        });
      }
    }
  }

  await attachDayActivity(
    token,
    graph.from,
    graph.to,
    data.data.user.id,
    data.data.user.activity,
    contributions
  );

  const yearStats = parseYearStats(year, data.data.user.yearStats);
  contributionCache.set(username.toLowerCase(), {
    contributions,
    expiresAt: Date.now() + GITHUB_CACHE_TTL_MS,
    version: GITHUB_CACHE_VERSION,
    yearStats,
  });

  return { contributions, yearStats };
};
