import type { Event } from "@/interfaces/content-item";
import { isoDateInBrisbane } from "@/lib/format-in-brisbane";

/** Calendar day for an event `date` field (YYYY-MM-DD in Brisbane). */
export const eventCalendarDay = (date: string | Date): string => {
  if (typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/u.test(date)) {
    return date;
  }
  return isoDateInBrisbane(date);
};

export const compareEventDaysAsc = (a: Event, b: Event): number =>
  eventCalendarDay(a.date).localeCompare(eventCalendarDay(b.date));

export const compareEventDaysDesc = (a: Event, b: Event): number =>
  compareEventDaysAsc(b, a);

export const partitionEventsByToday = (
  events: readonly Event[],
  today: string = isoDateInBrisbane()
): { past: Event[]; upcoming: Event[] } => {
  const upcoming: Event[] = [];
  const past: Event[] = [];

  for (const event of events) {
    const day = eventCalendarDay(event.date);
    if (day >= today) {
      upcoming.push(event);
    } else {
      past.push(event);
    }
  }

  upcoming.sort(compareEventDaysAsc);
  past.sort(compareEventDaysDesc);

  return { past, upcoming };
};

export const eventsPreviewList = (
  events: readonly Event[],
  limit = 7,
  today?: string
): Event[] => {
  const { past, upcoming } = partitionEventsByToday(events, today);
  const combined = [...upcoming, ...past];
  return combined.slice(0, limit);
};

export const formatEventVenue = (event: Event): string => {
  const city = event.city?.trim();
  if (city) {
    return `${event.venue}, ${city}`;
  }
  return event.venue;
};
