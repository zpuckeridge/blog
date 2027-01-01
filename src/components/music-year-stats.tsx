import { Menu } from "@base-ui/react/menu";
import type { ReactNode } from "react";
import { RxChevronDown } from "react-icons/rx";

import { expandableListSectionHeaderMainClassName } from "@/lib/expandable-list";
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

const statCardClassName =
  "flex min-w-0 flex-col gap-1 border border-border bg-muted px-3 py-2.5 dark:bg-neutral-900";

const YearSectionHeader = ({
  title,
  yearMenu,
}: {
  title: string;
  yearMenu?: ReactNode;
}) => (
  <div className="flex flex-wrap items-center justify-between gap-2">
    <div
      className={cn(expandableListSectionHeaderMainClassName, "min-w-0 flex-1")}
    >
      <p className="shrink-0 text-muted-foreground text-sm">{title}</p>
      <hr className="min-w-0 flex-1 border-dotted border-border" />
    </div>
    {yearMenu}
  </div>
);

const StatCard = ({
  detail,
  label,
  value,
  wide = false,
}: {
  detail?: string;
  label: string;
  value: string;
  wide?: boolean;
}) => (
  <article
    className={cn(
      statCardClassName,
      wide && "col-span-2 sm:col-span-2 lg:col-span-2"
    )}
  >
    <p className="m-0 text-muted-foreground text-xs">{label}</p>
    <p className="m-0 font-medium text-foreground text-xl tabular-nums leading-tight">
      {value}
    </p>
    {detail ? (
      <p
        className={cn(
          "m-0 text-muted-foreground text-xs",
          wide ? "line-clamp-2" : "truncate"
        )}
        title={detail}
      >
        {detail}
      </p>
    ) : null}
  </article>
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

interface StatCardData {
  detail?: string;
  key: string;
  label: string;
  value: string;
  wide?: boolean;
}

const playsCard = (
  summary: YearListeningSummary,
  initialYear: string,
  isCurrentYear: boolean
): StatCardData => ({
  key: "plays",
  label: isCurrentYear ? "Tracks played" : "Tracks",
  detail: isCurrentYear ? `So far in ${initialYear}` : `In ${initialYear}`,
  value: summary.plays.toLocaleString(),
  wide: true,
});

const streakCards = (summary: YearListeningSummary): StatCardData[] => {
  const cards: StatCardData[] = [];
  if (summary.longestStreakDays !== null && summary.longestStreakDays > 1) {
    cards.push({
      key: "longest-streak",
      label: "Longest streak",
      value: formatStreakDays(summary.longestStreakDays),
    });
  }
  if (summary.currentStreakDays !== null && summary.currentStreakDays > 0) {
    cards.push({
      key: "current-streak",
      label: "Current streak",
      value: formatStreakDays(summary.currentStreakDays),
    });
  }
  return cards;
};

const catalogueCards = (summary: YearListeningSummary): StatCardData[] => {
  const cards: StatCardData[] = [];
  if (summary.averageReleaseYear !== null) {
    cards.push({
      key: "release-year",
      label: "Average release year",
      detail: "Apple Music catalogue",
      value: String(summary.averageReleaseYear),
    });
  }
  if (summary.topDecadeLabel) {
    cards.push({
      key: "decade",
      label: "Top decade",
      value: summary.topDecadeLabel,
    });
  }
  return cards;
};

const detailStatCards = (summary: YearListeningSummary): StatCardData[] => {
  const cards: StatCardData[] = [];

  if (summary.uniqueSongs > 0) {
    cards.push({
      key: "songs",
      label: "Unique songs",
      value: summary.uniqueSongs.toLocaleString(),
    });
  }
  if (summary.uniqueArtists > 0) {
    cards.push({
      key: "artists",
      label: "Unique artists",
      value: summary.uniqueArtists.toLocaleString(),
    });
  }
  if (summary.uniqueAlbums > 0) {
    cards.push({
      key: "albums",
      label: "Unique albums",
      value: summary.uniqueAlbums.toLocaleString(),
    });
  }
  if (summary.estimatedMinutes !== null) {
    cards.push({
      key: "minutes",
      label: "Est. listening time",
      detail: `Full plays; ${summary.estimatedMinutesCoveredPlays.toLocaleString()} of ${summary.plays.toLocaleString()} with length`,
      value: formatMinutesEstimate(summary.estimatedMinutes),
    });
  }
  if (summary.topGenre) {
    cards.push({
      key: "genre",
      label: "Top genre",
      detail:
        summary.genreCount > 0
          ? `${summary.genreCount.toLocaleString()} genres`
          : undefined,
      value: summary.topGenre,
    });
  }
  if (summary.newArtistCount !== null && summary.newArtistCount > 0) {
    cards.push({
      key: "new-artists",
      label: "New artists",
      detail: "First play this year",
      value: summary.newArtistCount.toLocaleString(),
    });
  }

  cards.push(...streakCards(summary));

  if (summary.busiestWeekday) {
    cards.push({
      key: "weekday",
      label: "Busiest weekday",
      value: summary.busiestWeekday,
    });
  }
  if (summary.busiestHourLabel) {
    cards.push({
      key: "hour",
      label: "Busiest hour",
      detail: "Brisbane time",
      value: summary.busiestHourLabel,
    });
  }
  if (summary.lateNightShare !== null && summary.lateNightShare > 0) {
    cards.push({
      key: "late-night",
      label: "Midnight–4 am",
      value: formatYearStatShare(summary.lateNightShare),
    });
  }
  if (summary.repeatDayPeak) {
    cards.push({
      key: "repeat",
      label: "Most repeated in one day",
      detail: `${summary.repeatDayPeak.track} · ${summary.repeatDayPeak.artist} · ${formatPublishedLongDate(summary.repeatDayPeak.date)}`,
      value: `${summary.repeatDayPeak.count.toLocaleString()} plays`,
      wide: true,
    });
  }

  cards.push(...catalogueCards(summary));

  return cards;
};

const buildYearStatCards = (
  summary: YearListeningSummary,
  initialYear: string,
  isCurrentYear: boolean
): StatCardData[] => [
  playsCard(summary, initialYear, isCurrentYear),
  ...detailStatCards(summary),
];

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
          "inline-flex shrink-0 items-center justify-between gap-2 border border-input px-3 py-1 text-left text-muted-foreground shadow-xs outline-hidden select-none transition-transform duration-150 hover:bg-muted focus-visible:bg-muted active:scale-[0.97] data-[popup-open]:bg-muted data-[popup-open]:text-foreground",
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
  const sectionTitle = isCurrentYear
    ? yearSectionTitle(initialYear)
    : initialYear;
  const yearMenu = (
    <YearSelectMenu
      initialYear={initialYear}
      monthKey={monthKey}
      pagePath={pagePath}
      years={years}
    />
  );
  const statCards = hasData
    ? buildYearStatCards(summary, initialYear, isCurrentYear)
    : [];

  return (
    <section className="flex flex-col gap-3">
      <YearSectionHeader title={sectionTitle} yearMenu={yearMenu} />

      {hasData ? (
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          {statCards.map((card) => (
            <StatCard
              detail={card.detail}
              key={card.key}
              label={card.label}
              value={card.value}
              wide={card.wide}
            />
          ))}
        </div>
      ) : (
        <p className="m-0 text-muted-foreground text-sm">
          No listening logged for {initialYear} yet.
        </p>
      )}

      {summary.trackedSinceIso ? (
        <p className="m-0 text-muted-foreground text-xs">
          Tracked since {formatPublishedLongDate(summary.trackedSinceIso)}
        </p>
      ) : null}
    </section>
  );
};

export default MusicYearStats;
