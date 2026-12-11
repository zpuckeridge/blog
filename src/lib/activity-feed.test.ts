import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  clusterActivityEvents,
  createActivityEvent,
  cleanActivityTitle,
  formatActivityLocation,
  formatActivityTitle,
  formatActivityVisitLead,
  formatActivityVisitorLine,
  groupActivityEvents,
  isPublicActivityPath,
  pruneActivityEvents,
  summarizeActivityVisits,
} from "./activity-feed.ts";
import type { ActivityEvent } from "./activity-feed.ts";

const now = Date.parse("2026-09-23T03:00:00.000Z");

const createEvent = (
  id: string,
  occurredAt: string,
  path = "/about",
  visitorKey = "visitor-a",
  clientLabel: string | null = "Safari on macOS"
) => {
  const event = createActivityEvent(
    {
      city: "Brisbane",
      country: "AU",
      countryCode: "au",
      latitude: -27.47,
      longitude: 153.02,
      path,
      region: "Queensland",
      title: "About Zacchary",
    },
    id,
    new Date(occurredAt)
  );

  if (!event) {
    return null;
  }

  return { ...event, clientLabel, visitorKey };
};

const present = (event: ReturnType<typeof createEvent>): ActivityEvent => {
  if (!event) {
    throw new Error("expected an activity event");
  }
  return event;
};

describe("activity path validation", () => {
  it("excludes private, API, and activity routes", () => {
    assert.equal(isPublicActivityPath("/"), true);
    assert.equal(isPublicActivityPath("/about?from=home"), true);
    assert.equal(isPublicActivityPath("/activity"), false);
    assert.equal(isPublicActivityPath("/api/activity/feed"), false);
    assert.equal(isPublicActivityPath("/timeline/secret"), true);
    assert.equal(isPublicActivityPath("/video/private"), false);
  });
});

describe("createActivityEvent", () => {
  it("removes the site title suffix from page names", () => {
    assert.equal(cleanActivityTitle("About — Zacchary Puckeridge"), "About");
    assert.equal(
      formatActivityTitle("/", "Zacchary Puckeridge — Web developer"),
      "Home"
    );
    assert.equal(
      formatActivityTitle("/", "Song — Artist", "listened"),
      "Song — Artist"
    );
  });

  it("removes query strings and rounds location data", () => {
    const event = createEvent(
      "one",
      "2026-09-23T02:59:00.000Z",
      "/about?x=secret"
    );

    assert.ok(event);
    assert.equal(event.path, "/about");
    assert.equal(event.latitude, -27.5);
    assert.equal(event.longitude, 153);
    assert.equal(event.countryCode, "AU");
  });

  it("rejects invalid paths", () => {
    assert.equal(
      createActivityEvent(
        {
          path: "https://example.com/private",
          title: "Private",
        },
        "one",
        new Date(now)
      ),
      null
    );
  });
});

describe("pruneActivityEvents", () => {
  it("sorts newest first and drops events older than one day", () => {
    const events = [
      createEvent("old", "2026-09-22T02:59:00.000Z"),
      createEvent("new", "2026-09-23T02:59:00.000Z"),
      createEvent("middle", "2026-09-23T02:00:00.000Z"),
    ].filter((event) => event !== null);

    assert.deepEqual(
      pruneActivityEvents(events, now).map((event) => event.id),
      ["new", "middle"]
    );
  });
});

describe("activity clusters", () => {
  it("groups consecutive events from the same location", () => {
    const events = [
      createEvent("one", "2026-09-23T02:59:00.000Z", "/one"),
      createEvent("two", "2026-09-23T02:58:00.000Z", "/two"),
      (() => {
        const event = createActivityEvent(
          {
            city: "Sydney",
            country: "AU",
            countryCode: "AU",
            path: "/three",
            region: "New South Wales",
            title: "Three",
          },
          "three",
          new Date("2026-09-23T02:57:00.000Z")
        );
        return event
          ? { ...event, clientLabel: null, visitorKey: "visitor-sydney" }
          : null;
      })(),
    ].filter((event) => event !== null);

    const clusters = clusterActivityEvents(events);
    assert.deepEqual(
      clusters.map((cluster) => cluster.events.map((event) => event.id)),
      [["one", "two"], ["three"]]
    );
  });

  it("splits visitors at the same location when user agents differ", () => {
    const events = [
      createEvent("one", "2026-09-23T02:59:00.000Z", "/one", "visitor-a"),
      createEvent(
        "two",
        "2026-09-23T02:58:00.000Z",
        "/two",
        "visitor-b",
        "Chrome on Windows"
      ),
    ].filter((event) => event !== null);

    const clusters = clusterActivityEvents(events);
    assert.deepEqual(
      clusters.map((cluster) => cluster.events.map((event) => event.id)),
      [["one"], ["two"]]
    );
    const [firstEvent] = events;
    assert.ok(firstEvent);
    assert.equal(
      formatActivityLocation(firstEvent),
      "Brisbane, Queensland, AU"
    );
    assert.equal(
      formatActivityVisitorLine(firstEvent),
      "Someone from Brisbane, Queensland, AU · Safari on macOS"
    );
  });
});

describe("activity action groups", () => {
  it("groups scattered views of the same page in latest-first order", () => {
    const events = [
      createEvent("one", "2026-09-23T02:59:00.000Z", "/timeline"),
      createEvent("two", "2026-09-23T02:58:00.000Z", "/projects"),
      createEvent("three", "2026-09-23T02:57:00.000Z", "/timeline"),
    ].filter((event) => event !== null);

    assert.deepEqual(
      groupActivityEvents(events).map(({ event, count }) => ({
        count,
        path: event.path,
      })),
      [
        { count: 2, path: "/timeline" },
        { count: 1, path: "/projects" },
      ]
    );
  });
});

describe("activity visit summary", () => {
  it("counts visits, known places, and the page opened most", () => {
    const listen = present(
      createActivityEvent(
        {
          action: "listened",
          artist: "Mitski",
          city: "Melbourne",
          country: "Australia",
          countryCode: "AU",
          path: "/music",
          region: "Victoria",
          title: "My Love Mine All Mine",
        },
        "listen",
        new Date("2026-09-23T02:40:00.000Z")
      )
    );
    const events = [
      present(createEvent("about-new", "2026-09-23T02:59:00.000Z", "/about")),
      present(createEvent("about-old", "2026-09-23T02:50:00.000Z", "/about")),
      present(createEvent("home", "2026-09-23T02:45:00.000Z", "/")),
      { ...listen, visitorKey: "visitor-melbourne" },
      present(
        createActivityEvent(
          { path: "/colophon", title: "Colophon" },
          "nowhere",
          new Date("2026-09-23T02:30:00.000Z")
        )
      ),
    ];

    const summary = summarizeActivityVisits(events);
    assert.ok(summary);
    assert.equal(summary.visitCount, 5);
    assert.equal(summary.placeCount, 2);
    assert.equal(summary.opened?.path, "/about");
    assert.equal(summary.opened?.title, "About Zacchary");
    assert.equal(formatActivityVisitLead(summary), "5 visits from 2 places.");
  });

  it("picks the more recent page when opens tie", () => {
    const events = [
      present(createEvent("home", "2026-09-23T02:59:00.000Z", "/")),
      present(createEvent("about", "2026-09-23T02:40:00.000Z", "/about")),
    ];

    const summary = summarizeActivityVisits(events);
    assert.ok(summary);
    assert.equal(summary.opened?.path, "/");
    assert.equal(summary.opened?.title, "Home");
    assert.equal(formatActivityVisitLead(summary), "2 visits from 1 place.");
  });

  it("skips listens when choosing the page, and skips a feed with nothing in it", () => {
    const listen = present(
      createActivityEvent(
        {
          action: "listened",
          city: "Brisbane",
          country: "AU",
          countryCode: "AU",
          path: "/music",
          region: "Queensland",
          title: "Bag of Bones",
        },
        "listen",
        new Date("2026-09-23T02:40:00.000Z")
      )
    );

    const summary = summarizeActivityVisits([listen]);
    assert.ok(summary);
    assert.equal(summary.opened, null);
    assert.equal(summary.visitCount, 1);
    assert.equal(summary.placeCount, 1);
    assert.equal(formatActivityVisitLead(summary), "1 visit from 1 place.");
    assert.equal(summarizeActivityVisits([]), null);
  });

  it("drops the place clause when no event has a location", () => {
    const summary = summarizeActivityVisits([
      present(
        createActivityEvent(
          { path: "/colophon", title: "Colophon" },
          "one",
          new Date("2026-09-23T02:30:00.000Z")
        )
      ),
    ]);

    assert.ok(summary);
    assert.equal(summary.placeCount, 0);
    assert.equal(summary.opened?.title, "Colophon");
    assert.equal(formatActivityVisitLead(summary), "1 visit.");
  });
});
