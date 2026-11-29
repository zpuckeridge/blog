import {
  YOUTUBE_SEARCH_DAILY_LIMIT,
  YOUTUBE_WRITE_DAILY_LIMIT,
  YOUTUBE_WRITE_UNIT_COST,
} from "@/lib/playlist-sync/limits";
import type { YoutubeQuotaState } from "@/lib/playlist-sync/types";

const pacificDayFormatter = new Intl.DateTimeFormat("en-CA", {
  day: "2-digit",
  month: "2-digit",
  timeZone: "America/Los_Angeles",
  year: "numeric",
});

/** YouTube resets the Data API quota at midnight Pacific Time. */
export const youtubeQuotaDay = (now: number): string =>
  pacificDayFormatter.format(new Date(now));

export const quotaForDay = (
  quota: YoutubeQuotaState,
  day: string
): YoutubeQuotaState =>
  quota.day === day ? quota : { day, searches: 0, writeUnits: 0 };

export const takeYoutubeSearch = (
  quota: YoutubeQuotaState,
  day: string
): { allowed: boolean; quota: YoutubeQuotaState } => {
  const current = quotaForDay(quota, day);
  if (current.searches >= YOUTUBE_SEARCH_DAILY_LIMIT) {
    return { allowed: false, quota: current };
  }

  return {
    allowed: true,
    quota: { ...current, searches: current.searches + 1 },
  };
};

export const takeYoutubeWrites = (
  quota: YoutubeQuotaState,
  day: string,
  units = YOUTUBE_WRITE_UNIT_COST
): { allowed: boolean; quota: YoutubeQuotaState } => {
  const current = quotaForDay(quota, day);
  if (current.writeUnits + units > YOUTUBE_WRITE_DAILY_LIMIT) {
    return { allowed: false, quota: current };
  }

  return {
    allowed: true,
    quota: { ...current, writeUnits: current.writeUnits + units },
  };
};
