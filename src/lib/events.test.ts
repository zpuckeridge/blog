import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { Event } from "@/interfaces/content-item";

import {
  eventCalendarDay,
  eventsPreviewList,
  formatEventVenue,
  partitionEventsByToday,
} from "./events.ts";

const stubEvent = (
  overrides: Partial<Event> & Pick<Event, "date" | "title">
): Event =>
  ({
    date_created: new Date("2024-01-01"),
    date_updated: new Date("2024-01-01"),
    id: 1,
    status: "published",
    venue: "The Tivoli",
    ...overrides,
  }) as Event;

describe("events", () => {
  it("partitions and sorts upcoming and past by Brisbane calendar day", () => {
    const events = [
      stubEvent({ date: "2026-12-01", id: 1, title: "Later" }),
      stubEvent({ date: "2026-01-15", id: 2, title: "Soon" }),
      stubEvent({ date: "2025-01-01", id: 3, title: "Old" }),
      stubEvent({ date: "2024-06-01", id: 4, title: "Older" }),
    ];

    const { past, upcoming } = partitionEventsByToday(events, "2026-01-01");

    assert.deepEqual(
      upcoming.map((event) => event.title),
      ["Soon", "Later"]
    );
    assert.deepEqual(
      past.map((event) => event.title),
      ["Old", "Older"]
    );
  });

  it("builds a preview with upcoming first then recent past", () => {
    const events = [
      stubEvent({ date: "2026-12-01", id: 1, title: "A" }),
      stubEvent({ date: "2026-02-01", id: 2, title: "B" }),
      stubEvent({ date: "2025-01-01", id: 3, title: "C" }),
      stubEvent({ date: "2024-01-01", id: 4, title: "D" }),
    ];

    const preview = eventsPreviewList(events, 3, "2026-01-01");
    assert.deepEqual(
      preview.map((event) => event.title),
      ["B", "A", "C"]
    );
  });

  it("keeps bare YYYY-MM-DD dates as calendar days", () => {
    assert.equal(eventCalendarDay("2026-03-09"), "2026-03-09");
  });

  it("formats venue with optional city", () => {
    assert.equal(
      formatEventVenue(stubEvent({ date: "2026-01-01", title: "Gig" })),
      "The Tivoli"
    );
    assert.equal(
      formatEventVenue(
        stubEvent({ city: "Brisbane", date: "2026-01-01", title: "Gig" })
      ),
      "The Tivoli, Brisbane"
    );
  });
});
