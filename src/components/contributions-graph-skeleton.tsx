const WEEK_COLUMNS = 53;
const DAYS_PER_WEEK = 7;

/** Placeholder heatmap while GitHub contribution data loads. */
const ContributionsGraphSkeleton = () => (
  <div
    aria-busy="true"
    aria-label="Loading contribution graph"
    className="w-full space-y-2"
    data-contributions-graph-skeleton
    role="status"
  >
    <div className="flex justify-end gap-[4px] overflow-hidden">
      {Array.from({ length: WEEK_COLUMNS }, (_, weekIndex) => (
        <div
          className="flex flex-col gap-[4px]"
          key={`contribution-skeleton-week-${weekIndex}`}
        >
          {Array.from({ length: DAYS_PER_WEEK }, (_day, dayIndex) => (
            <div
              aria-hidden="true"
              className="h-[9px] w-[9px] animate-pulse bg-muted"
              key={`contribution-skeleton-day-${weekIndex}-${dayIndex}`}
            />
          ))}
        </div>
      ))}
    </div>
    <div className="h-5 w-56 max-w-full animate-pulse bg-muted" />
  </div>
);

export default ContributionsGraphSkeleton;
