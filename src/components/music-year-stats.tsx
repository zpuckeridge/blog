import { Menu } from "@base-ui/react/menu";
import { RxChevronDown } from "react-icons/rx";

import {
  expandableListMetaClassName,
  expandableListSectionHeaderMainClassName,
} from "@/lib/expandable-list";
import { formatPublishedLongDate } from "@/lib/format-in-brisbane";
import {
  formatStreakDays,
  formatYearStatShare,
  hasYearListeningData,
  yearSectionTitle,
} from "@/lib/listening-year-stats";
import type { YearListeningSummary } from "@/lib/listening-year-stats";
import { cn } from "@/lib/utils";

const menuEase = "ease-[cubic-bezier(0.23,1,0.32,1)]";

const menuPopupClassName = cn(
  "z-50 max-h-60 min-w-(--anchor-width) origin-(--transform-origin) overflow-y-auto bg-muted text-foreground text-sm outline-hidden dark:bg-neutral-900 dark:text-muted-foreground",
  "transition-[scale,opacity] duration-150 data-[instant]:transition-none data-[ending-style]:scale-95 data-[ending-style]:opacity-0 data-[starting-style]:scale-95 data-[starting-style]:opacity-0",
  menuEase
);

const menuItemClassName =
  "flex items-baseline gap-2 px-3 py-1 outline-hidden select-none data-highlighted:bg-background data-highlighted:text-foreground";

const YearSectionHeader = ({ title }: { title: string }) => (
  <div className={expandableListSectionHeaderMainClassName}>
    <p className="shrink-0 text-muted-foreground text-sm">{title}</p>
    <hr className="min-w-0 flex-1 border-dotted border-border" />
  </div>
);

const StatRow = ({
  label,
  meta,
  value,
}: {
  label: string;
  meta?: string;
  value: string;
}) => (
  <li className="flex min-w-0 items-baseline justify-between gap-3 text-sm">
    <span className="min-w-0 text-muted-foreground">{label}</span>
    <span className="shrink-0 text-right">
      <span className="tabular-nums">{value}</span>
      {meta ? (
        <span
          className={cn(
            expandableListMetaClassName,
            "mt-0.5 block text-muted-foreground text-xs"
          )}
        >
          {meta}
        </span>
      ) : null}
    </span>
  </li>
);

const formatMinutesEstimate = (minutes: number): string => {
  if (minutes < 60) {
    return `~${minutes.toLocaleString()} min`;
  }

  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  if (remainder === 0) {
    return `~${hours.toLocaleString()} h`;
  }

  return `~${hours.toLocaleString()} h ${remainder} min`;
};

interface StatRowData {
  key: string;
  label: string;
  meta?: string;
  value: string;
}

const buildYearStatRows = (summary: YearListeningSummary): StatRowData[] => {
  const rows: StatRowData[] = [];

  const push = (row: StatRowData | null): void => {
    if (row) {
      rows.push(row);
    }
  };

  if (summary.uniqueSongs > 0) {
    push({
      key: "songs",
      label: "Unique songs",
      value: summary.uniqueSongs.toLocaleString(),
    });
  }

  if (summary.uniqueArtists > 0) {
    push({
      key: "artists",
      label: "Unique artists",
      value: summary.uniqueArtists.toLocaleString(),
    });
  }

  if (summary.uniqueAlbums > 0) {
    push({
      key: "albums",
      label: "Unique albums",
      value: summary.uniqueAlbums.toLocaleString(),
    });
  }

  if (summary.estimatedMinutes !== null) {
    push({
      key: "minutes",
      label: "Estimated listening time",
      meta: `Assumes full plays; ${summary.estimatedMinutesCoveredPlays.toLocaleString()} of ${summary.plays.toLocaleString()} plays had a cached song length.`,
      value: formatMinutesEstimate(summary.estimatedMinutes),
    });
  }

  if (summary.topGenre) {
    push({
      key: "genre",
      label: "Top genre",
      meta:
        summary.genreCount > 0
          ? `${summary.genreCount.toLocaleString()} genres`
          : undefined,
      value: summary.topGenre,
    });
  }

  if (summary.newArtistCount !== null && summary.newArtistCount > 0) {
    push({
      key: "new-artists",
      label: "New artists",
      meta: "First play this year",
      value: summary.newArtistCount.toLocaleString(),
    });
  }

  if (summary.longestStreakDays !== null && summary.longestStreakDays > 1) {
    push({
      key: "longest-streak",
      label: "Longest listening streak",
      value: formatStreakDays(summary.longestStreakDays),
    });
  }

  if (summary.currentStreakDays !== null && summary.currentStreakDays > 0) {
    push({
      key: "current-streak",
      label: "Current streak",
      value: formatStreakDays(summary.currentStreakDays),
    });
  }

  if (summary.busiestWeekday) {
    push({
      key: "weekday",
      label: "Busiest weekday",
      value: summary.busiestWeekday,
    });
  }

  if (summary.busiestHourLabel) {
    push({
      key: "hour",
      label: "Busiest hour",
      meta: "Brisbane time",
      value: summary.busiestHourLabel,
    });
  }

  if (summary.lateNightShare !== null && summary.lateNightShare > 0) {
    push({
      key: "late-night",
      label: "Midnight–4 am plays",
      value: formatYearStatShare(summary.lateNightShare),
    });
  }

  if (summary.repeatDayPeak) {
    push({
      key: "repeat",
      label: "Most repeated song in one day",
      meta: `${summary.repeatDayPeak.track} · ${summary.repeatDayPeak.artist} · ${formatPublishedLongDate(summary.repeatDayPeak.date)}`,
      value: summary.repeatDayPeak.count.toLocaleString(),
    });
  }

  if (summary.averageReleaseYear !== null) {
    push({
      key: "release-year",
      label: "Average release year",
      meta: "From Apple Music catalogue dates",
      value: String(summary.averageReleaseYear),
    });
  }

  if (summary.topDecadeLabel) {
    push({
      key: "decade",
      label: "Top decade",
      value: summary.topDecadeLabel,
    });
  }

  return rows;
};

const YearSelectMenu = ({
  initialYear,
  monthKey,
  pagePath,
  years,
}: {
  initialYear: string;
  monthKey?: string;
  pagePath: string;
  years: string[];
}) => {
  if (years.length <= 1) {
    return null;
  }

  const yearHref = (year: string): string => {
    const params = new URLSearchParams();
    if (monthKey?.startsWith(`${year}-`)) {
      params.set("month", monthKey);
    }
    params.set("year", year);
    return `${pagePath}?${params.toString()}`;
  };

  return (
    <Menu.Root>
      <Menu.Trigger
        aria-label="Choose year"
        className={cn(
          "inline-flex items-center justify-between gap-2 border border-input px-3 py-1 text-left text-muted-foreground shadow-xs outline-hidden select-none transition-transform duration-150 hover:bg-muted focus-visible:bg-muted active:scale-[0.97] data-[popup-open]:bg-muted data-[popup-open]:text-foreground",
          menuEase
        )}
      >
        <span>{initialYear}</span>
        <RxChevronDown aria-hidden="true" className="size-3.5 shrink-0" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner align="start" sideOffset={6}>
          <Menu.Popup className={menuPopupClassName}>
            {years.map((year) => (
              <Menu.LinkItem
                aria-current={year === initialYear ? "page" : undefined}
                className={cn(
                  menuItemClassName,
                  year === initialYear && "text-foreground"
                )}
                href={yearHref(year)}
                key={year}
              >
                {year}
              </Menu.LinkItem>
            ))}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
};

const MusicYearStats = ({
  initialYear,
  isCurrentYear,
  monthKey,
  pagePath = "/music",
  summary,
  years,
}: {
  initialYear: string;
  isCurrentYear: boolean;
  monthKey?: string;
  pagePath?: string;
  summary: YearListeningSummary;
  years: string[];
}) => {
  const hasData = hasYearListeningData(summary);
  const statRows = buildYearStatRows(summary);
  const sectionTitle = isCurrentYear
    ? yearSectionTitle(initialYear)
    : initialYear;

  return (
    <section className="flex flex-col gap-3">
      <YearSectionHeader title={sectionTitle} />
      <div className="flex flex-wrap items-center justify-between gap-y-2 text-sm">
        {hasData ? (
          <p className="m-0 text-muted-foreground tabular-nums">
            {summary.plays.toLocaleString()} tracks{" "}
            {isCurrentYear ? `played in ${initialYear}` : `in ${initialYear}`}
          </p>
        ) : (
          <p className="m-0 text-muted-foreground">
            No listening logged for {initialYear} yet.
          </p>
        )}
        <YearSelectMenu
          initialYear={initialYear}
          monthKey={monthKey}
          pagePath={pagePath}
          years={years}
        />
      </div>

      {hasData && statRows.length > 0 ? (
        <ul className="m-0 flex list-none flex-col gap-1 p-0">
          {statRows.map((row) => (
            <StatRow
              key={row.key}
              label={row.label}
              meta={row.meta}
              value={row.value}
            />
          ))}
        </ul>
      ) : null}

      {summary.trackedSinceIso ? (
        <p className="m-0 text-muted-foreground text-xs">
          Tracked since {formatPublishedLongDate(summary.trackedSinceIso)}
        </p>
      ) : null}
    </section>
  );
};

export default MusicYearStats;
