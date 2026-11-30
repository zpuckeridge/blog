import { buildContributionSummaryLines } from "@/lib/contribution-summary";
import type { ContributionCollectionStats } from "@/lib/contribution-summary";
import type { CursorUsageSnapshot } from "@/lib/cursor-usage";

interface ContributionSummaryProps {
  cursorUsage?: CursorUsageSnapshot | null;
  year: number;
  yearStats?: ContributionCollectionStats | null;
  yearTotalContributions: number;
}

const ContributionSummary = ({
  cursorUsage = null,
  year,
  yearStats = null,
  yearTotalContributions,
}: ContributionSummaryProps) => {
  const { headline } = buildContributionSummaryLines({
    cursorUsage,
    year,
    yearStats,
    yearTotalContributions,
  });

  return (
    <p className="text-muted-foreground text-sm" data-contribution-summary>
      {headline}
    </p>
  );
};

export default ContributionSummary;
