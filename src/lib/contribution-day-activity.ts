import {
  isoDateInBrisbane,
  formatPublishedLongDate,
} from "@/lib/format-in-brisbane";
import type { ContributionDay } from "@/lib/github-contributions";
import { siteLocale } from "@/lib/site";

export interface ContributionDayActivity {
  commits: number;
  issues: number;
  /** Null when line totals could not be loaded. */
  linesAdded: number | null;
  linesRemoved: number | null;
  pullRequests: number;
  repositories: number;
  reviews: number;
}

export interface CommitDayInput {
  commitCount: number;
  occurredAt: string;
  repository: string;
}

export interface LineChangeInput {
  additions: number;
  committedDate: string;
  deletions: number;
}

const countLabel = (count: number, singular: string, plural: string): string =>
  `${count.toLocaleString(siteLocale)} ${count === 1 ? singular : plural}`;

const emptyActivity = (): {
  commits: number;
  issues: number;
  linesAdded: number;
  linesRemoved: number;
  pullRequests: number;
  repositories: Set<string>;
  reviews: number;
} => ({
  commits: 0,
  issues: 0,
  linesAdded: 0,
  linesRemoved: 0,
  pullRequests: 0,
  repositories: new Set(),
  reviews: 0,
});

const addEvents = (
  days: Map<string, ReturnType<typeof emptyActivity>>,
  events: readonly CommitDayInput[],
  field: "commits" | "issues" | "pullRequests" | "reviews"
): void => {
  for (const event of events) {
    const date = isoDateInBrisbane(event.occurredAt);
    const existing = days.get(date);
    const day = existing ?? emptyActivity();
    if (!existing) {
      days.set(date, day);
    }
    day[field] += event.commitCount;
    day.repositories.add(event.repository);
  }
};

export const buildDayActivity = (
  commits: readonly CommitDayInput[],
  issues: readonly CommitDayInput[],
  pullRequests: readonly CommitDayInput[],
  reviews: readonly CommitDayInput[],
  lines: readonly LineChangeInput[],
  linesKnown: boolean
): Map<string, ContributionDayActivity> => {
  const days = new Map<string, ReturnType<typeof emptyActivity>>();
  addEvents(days, commits, "commits");
  addEvents(days, issues, "issues");
  addEvents(days, pullRequests, "pullRequests");
  addEvents(days, reviews, "reviews");

  if (linesKnown) {
    for (const line of lines) {
      const date = isoDateInBrisbane(line.committedDate);
      const existing = days.get(date);
      const day = existing ?? emptyActivity();
      if (!existing) {
        days.set(date, day);
      }
      day.linesAdded += line.additions;
      day.linesRemoved += line.deletions;
    }
  }

  const activity = new Map<string, ContributionDayActivity>();
  for (const [date, day] of days) {
    activity.set(date, {
      commits: day.commits,
      issues: day.issues,
      linesAdded: linesKnown ? day.linesAdded : null,
      linesRemoved: linesKnown ? day.linesRemoved : null,
      pullRequests: day.pullRequests,
      repositories: day.repositories.size,
      reviews: day.reviews,
    });
  }

  return activity;
};

export const formatContributionPopover = (day: ContributionDay): string => {
  const date = formatPublishedLongDate(day.date);
  const { activity } = day;
  const contributionLine = `${countLabel(day.contributionCount, "contribution", "contributions")} on ${date}`;
  if (!activity) {
    return contributionLine;
  }

  const counted =
    activity.commits +
    activity.issues +
    activity.pullRequests +
    activity.reviews;
  if (counted === 0 && day.contributionCount > 0) {
    return contributionLine;
  }

  const lines = [
    date,
    countLabel(day.contributionCount, "contribution", "contributions"),
    countLabel(activity.commits, "commit", "commits"),
    countLabel(activity.issues, "issue", "issues"),
    countLabel(activity.pullRequests, "pull request", "pull requests"),
    countLabel(activity.reviews, "pull request review", "pull request reviews"),
    countLabel(
      activity.repositories,
      "repository touched",
      "repositories touched"
    ),
  ];

  if (activity.linesAdded !== null && activity.linesRemoved !== null) {
    lines.push(
      countLabel(activity.linesAdded, "line added", "lines added"),
      countLabel(activity.linesRemoved, "line removed", "lines removed")
    );
  }

  return lines.join("\n");
};
