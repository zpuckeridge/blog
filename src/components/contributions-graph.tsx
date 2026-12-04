import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import useSWR from "swr";

import ContributionSummary from "@/components/contribution-summary";
import ContributionsGraphSkeleton from "@/components/contributions-graph-skeleton";
import { formatContributionPopover } from "@/lib/contribution-day-activity";
import type { ContributionCollectionStats } from "@/lib/contribution-summary";
import {
  getContributionColor,
  summarizeContributions,
} from "@/lib/contributions-graph";
import type { ContributionDay } from "@/lib/github-contributions";
import { siteLocale } from "@/lib/site";
import { cn } from "@/lib/utils";

interface GitHubContributionsProps {
  initialContributions?: ContributionDay[];
  username: string;
}

interface ContributionsPayload {
  contributions?: ContributionDay[];
  error?: string;
  resetTime?: number | string;
  yearStats?: ContributionCollectionStats | null;
}

interface HoverState {
  day: ContributionDay;
  left: number;
  top: number;
}

type ContributionWeek = (ContributionDay | null)[];

const fetcher = async (url: string) => {
  const response = await fetch(url);
  const data = (await response.json()) as ContributionsPayload;

  if (!response.ok) {
    if (response.status === 401) {
      throw new Error("GitHub authentication failed - token may be expired");
    }
    if (response.status === 403) {
      throw new Error("GitHub access forbidden - check API permissions");
    }
    if (response.status === 404) {
      throw new Error(`GitHub user not found`);
    }
    if (response.status === 429) {
      const resetTime = data.resetTime
        ? new Date(data.resetTime).toLocaleString(siteLocale)
        : "soon";
      throw new Error(`GitHub API rate limit exceeded. Resets at ${resetTime}`);
    }
    throw new Error(
      data.error || `HTTP ${response.status}: Failed to fetch contributions`
    );
  }

  if (data.error) {
    throw new Error(data.error);
  }

  const list = data.contributions ?? [];
  return {
    contributions: list as ContributionDay[],
    yearStats: data.yearStats ?? null,
  };
};

const useContributionLazyLoading = (
  containerElementRef: React.RefObject<HTMLDivElement | null>,
  hasInitialContributions: boolean
) => {
  const [shouldFetch, setShouldFetch] = useState(false);

  useEffect(() => {
    const element = containerElementRef.current;
    if (!element || shouldFetch || hasInitialContributions) {
      return;
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) {
          return;
        }
        setShouldFetch(true);
        observer.disconnect();
      },
      {
        rootMargin: "160px",
      }
    );

    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [containerElementRef, hasInitialContributions, shouldFetch]);

  return shouldFetch;
};

const useContributionKeyboardNavigation = (
  weeks: ContributionWeek[],
  containerElementRef: React.RefObject<HTMLDivElement | null>
) => {
  const [focusedDate, setFocusedDate] = useState<string | null>(null);

  const moveFocus = (
    weekIndex: number,
    dayIndex: number,
    deltaWeek: number,
    deltaDay: number
  ) => {
    let nextWeek = weekIndex + deltaWeek;
    let nextDay = dayIndex + deltaDay;
    while (
      nextWeek >= 0 &&
      nextWeek < weeks.length &&
      nextDay >= 0 &&
      nextDay < 7
    ) {
      const cell = weeks[nextWeek]?.[nextDay];
      if (cell) {
        setFocusedDate(cell.date);
        const button =
          containerElementRef.current?.querySelector<HTMLButtonElement>(
            `[data-date="${cell.date}"]`
          );
        button?.focus();
        return;
      }
      nextWeek += deltaWeek;
      nextDay += deltaDay;
    }
  };

  const handleDayKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    weekIndex: number,
    dayIndex: number
  ) => {
    switch (event.key) {
      case "ArrowDown": {
        event.preventDefault();
        moveFocus(weekIndex, dayIndex, 0, 1);
        break;
      }
      case "ArrowUp": {
        event.preventDefault();
        moveFocus(weekIndex, dayIndex, 0, -1);
        break;
      }
      case "ArrowRight": {
        event.preventDefault();
        moveFocus(weekIndex, dayIndex, 1, 0);
        break;
      }
      case "ArrowLeft": {
        event.preventDefault();
        moveFocus(weekIndex, dayIndex, -1, 0);
        break;
      }
      default: {
        break;
      }
    }
  };

  return { focusedDate, handleDayKeyDown, setFocusedDate };
};

interface ContributionsGridProps {
  activeDate: string | null;
  hover: HoverState | null;
  maxContributionCount: number;
  onDayFocus: (day: ContributionDay, element: HTMLButtonElement) => void;
  onDayMouseEnter: (day: ContributionDay, element: HTMLButtonElement) => void;
  onGridLeave: () => void;
  onKeyDown: (
    event: React.KeyboardEvent<HTMLButtonElement>,
    weekIndex: number,
    dayIndex: number
  ) => void;
  todayIso: string;
  weeks: ContributionWeek[];
}

const ContributionsGrid = ({
  activeDate,
  hover,
  maxContributionCount,
  onDayFocus,
  onDayMouseEnter,
  onGridLeave,
  onKeyDown,
  todayIso,
  weeks,
}: ContributionsGridProps) => (
  <div
    className="flex justify-end gap-[4px] overflow-hidden"
    data-contribution-grid
    onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
        onGridLeave();
      }
    }}
    onMouseLeave={onGridLeave}
  >
    {weeks.map((week, weekIndex) => {
      const weekStartDate =
        week.find((day) => day !== null)?.date ?? `week-${weekIndex}`;
      return (
        <div className="flex flex-col gap-[4px]" key={weekStartDate}>
          {week.map((day, dayIndex) =>
            day ? (
              <button
                aria-label={formatContributionPopover(day).replaceAll(
                  "\n",
                  ", "
                )}
                className={cn(
                  "contribution-day h-[9px] w-[9px]",
                  getContributionColor(
                    day.contributionCount,
                    maxContributionCount
                  ),
                  day.date === todayIso && "contribution-day-today"
                )}
                data-date={day.date}
                data-hovered={hover?.day.date === day.date ? "" : undefined}
                key={day.date}
                onFocus={(event) => onDayFocus(day, event.currentTarget)}
                onKeyDown={(event) => onKeyDown(event, weekIndex, dayIndex)}
                onMouseEnter={(event) =>
                  onDayMouseEnter(day, event.currentTarget)
                }
                tabIndex={day.date === activeDate ? 0 : -1}
                type="button"
              />
            ) : (
              <div
                aria-hidden="true"
                className="h-[9px] w-[9px]"
                key={`empty-${weekStartDate}-${dayIndex}`}
              />
            )
          )}
        </div>
      );
    })}
  </div>
);

const ContributionsError = ({
  containerElementRef,
  fetchError,
}: {
  containerElementRef: React.RefObject<HTMLDivElement | null>;
  fetchError: unknown;
}) => (
  <div
    className="flex w-full items-center border-0 bg-transparent p-0 text-left"
    ref={containerElementRef}
  >
    <div className="text-muted-foreground text-sm">
      <p>GitHub contributions unavailable</p>
      <p className="text-red-500 dark:text-red-400">
        {fetchError instanceof Error
          ? fetchError.message
          : "Failed to load contributions"}
      </p>
    </div>
  </div>
);

const ContributionsTooltip = ({ hover }: { hover: HoverState | null }) =>
  hover
    ? createPortal(
        <div
          className="pointer-events-none fixed z-50 w-max max-w-[18rem] -translate-x-1/2 -translate-y-full whitespace-pre-line rounded-md border border-border bg-popover px-3 py-2 text-popover-foreground text-xs shadow-md"
          role="tooltip"
          style={{ left: hover.left, top: hover.top }}
        >
          {formatContributionPopover(hover.day)}
        </div>,
        document.body
      )
    : null;

const ContributionsGraph = ({
  initialContributions,
  username,
}: GitHubContributionsProps) => {
  const hasInitialContributions = Boolean(initialContributions);
  const containerElementRef = useRef<HTMLDivElement | null>(null);
  const [hover, setHover] = useState<HoverState | null>(null);
  const shouldFetch = useContributionLazyLoading(
    containerElementRef,
    hasInitialContributions
  );

  const {
    data: fetched,
    error: fetchError,
    isLoading,
  } = useSWR<{
    contributions: ContributionDay[];
    yearStats: ContributionCollectionStats | null;
  }>(
    shouldFetch && !hasInitialContributions
      ? `/api/github/contributions/graph?username=${encodeURIComponent(username)}`
      : null,
    fetcher,
    {
      dedupingInterval: 1000 * 60 * 30,
      fallbackData: initialContributions
        ? { contributions: initialContributions, yearStats: null }
        : undefined,
      revalidateIfStale: false,
      revalidateOnFocus: false,
    }
  );

  const contributions = fetched?.contributions ?? initialContributions ?? [];
  const yearStats = fetched?.yearStats ?? null;
  const summary = summarizeContributions(contributions);
  const {
    currentYear,
    maxContributionCount,
    todayIso,
    weeks,
    yearTotalContributions,
  } = summary;

  const showDayTip = (day: ContributionDay, element: HTMLElement) => {
    const rect = element.getBoundingClientRect();
    const desired = rect.left + rect.width / 2;
    const half = 136;
    const clamped = Math.min(Math.max(desired, half), window.innerWidth - half);
    setHover({
      day,
      left: clamped,
      top: rect.top - 6,
    });
  };

  const { focusedDate, handleDayKeyDown, setFocusedDate } =
    useContributionKeyboardNavigation(weeks, containerElementRef);

  const firstDayDate = weeks.flat().find((day) => day !== null)?.date ?? null;
  const activeDate = focusedDate ?? todayIso ?? firstDayDate;

  if (fetchError) {
    return (
      <ContributionsError
        containerElementRef={containerElementRef}
        fetchError={fetchError}
      />
    );
  }

  const showSkeleton =
    !hasInitialContributions &&
    contributions.length === 0 &&
    (!shouldFetch || isLoading);

  return (
    <div
      className="w-full border-0 bg-transparent p-0 text-left"
      ref={containerElementRef}
    >
      {showSkeleton ? (
        <ContributionsGraphSkeleton />
      ) : (
        <div className="space-y-2">
          <ContributionsGrid
            activeDate={activeDate}
            hover={hover}
            maxContributionCount={maxContributionCount}
            onDayFocus={(day, element) => {
              setFocusedDate(day.date);
              showDayTip(day, element);
            }}
            onDayMouseEnter={showDayTip}
            onGridLeave={() => setHover(null)}
            onKeyDown={handleDayKeyDown}
            todayIso={todayIso}
            weeks={weeks}
          />
          <ContributionSummary
            year={currentYear}
            yearStats={yearStats}
            yearTotalContributions={yearTotalContributions}
          />
          <ContributionsTooltip hover={hover} />
        </div>
      )}
    </div>
  );
};

export default ContributionsGraph;
