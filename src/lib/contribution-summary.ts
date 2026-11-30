import type { CursorUsageSnapshot } from "@/lib/cursor-usage-snapshot";
import {
  calendarYearInBrisbane,
  isoDateInBrisbane,
} from "@/lib/format-in-brisbane";
import { siteLocale } from "@/lib/site";

export interface ContributionCollectionStats {
  repositoryCount: number;
  totalCommits: number;
  year: number;
}

export interface ContributionSummaryInput {
  cursorUsage: CursorUsageSnapshot | null;
  year: number;
  yearStats: ContributionCollectionStats | null;
  yearTotalContributions: number;
}

const formatCount = (value: number): string => value.toLocaleString(siteLocale);

export const brisbaneYearContributionBounds = (
  year: number,
  at: Date = new Date()
): { from: string; to: string } => {
  const currentYear = calendarYearInBrisbane(at);
  const from = `${year}-01-01T00:00:00+10:00`;
  const to =
    year >= currentYear ? at.toISOString() : `${year}-12-31T23:59:59.999+10:00`;
  return { from, to };
};

/** Window matching the homepage heatmap (rolling 12 months through now). */
export const contributionGraphBounds = (
  at: Date = new Date()
): { from: string; to: string } => {
  const start = new Date(at);
  start.setMonth(start.getMonth() - 12);
  return {
    from: `${isoDateInBrisbane(start)}T00:00:00+10:00`,
    to: at.toISOString(),
  };
};

export const repositoryCountFromCommitContributions = (
  repositories: { contributions: { totalCount: number } }[] | undefined
): number =>
  (repositories ?? []).filter((entry) => entry.contributions.totalCount > 0)
    .length;

export const buildContributionSummaryLines = ({
  cursorUsage,
  year,
  yearStats,
  yearTotalContributions,
}: ContributionSummaryInput): { headline: string; details: string[] } => {
  const contributionWord =
    yearTotalContributions === 1 ? "contribution" : "contributions";
  const headline = `${formatCount(yearTotalContributions)} ${contributionWord} in ${year}`;
  const details: string[] = [];

  if (yearStats && yearStats.year === year) {
    const repoWord =
      yearStats.repositoryCount === 1 ? "repository" : "repositories";
    details.push(
      `${formatCount(yearStats.totalCommits)} commits across ${formatCount(yearStats.repositoryCount)} ${repoWord}`
    );
  }

  if (cursorUsage) {
    const tokenParts = [
      `${formatCount(cursorUsage.totalTokens)} Cursor tokens all time`,
    ];
    if (typeof cursorUsage.todayTokens === "number") {
      tokenParts.push(`${formatCount(cursorUsage.todayTokens)} today`);
    } else if (typeof cursorUsage.dailyAverage === "number") {
      tokenParts.push(`${formatCount(cursorUsage.dailyAverage)} daily average`);
    }
    details.push(tokenParts.join(" · "));
  }

  return { details, headline };
};
