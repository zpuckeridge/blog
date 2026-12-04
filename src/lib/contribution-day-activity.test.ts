import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  buildDayActivity,
  formatContributionPopover,
} from "@/lib/contribution-day-activity";
import type { ContributionDay } from "@/lib/github-contributions";

const day = (activity: ContributionDay["activity"]): ContributionDay => ({
  activity,
  color: "#000",
  contributionCount: 4,
  date: "2026-03-12",
});

describe("buildDayActivity", () => {
  it("sums commits and counts repositories for a Brisbane day", () => {
    const activity = buildDayActivity(
      [
        {
          commitCount: 2,
          occurredAt: "2026-03-11T14:30:00Z",
          repository: "zpuckeridge/blog",
        },
        {
          commitCount: 1,
          occurredAt: "2026-03-11T20:00:00Z",
          repository: "zpuckeridge/blog",
        },
        {
          commitCount: 4,
          occurredAt: "2026-03-11T22:00:00Z",
          repository: "obambulo-studio/listwell",
        },
      ],
      [
        {
          commitCount: 1,
          occurredAt: "2026-03-11T18:00:00Z",
          repository: "zpuckeridge/blog",
        },
      ],
      [],
      [
        {
          commitCount: 2,
          occurredAt: "2026-03-11T19:00:00Z",
          repository: "obambulo-studio/ackless",
        },
      ],
      [
        {
          additions: 10,
          committedDate: "2026-03-11T15:00:00Z",
          deletions: 2,
        },
        {
          additions: 3,
          committedDate: "2026-03-11T16:00:00Z",
          deletions: 1,
        },
      ],
      true
    );

    assert.deepEqual(activity.get("2026-03-12"), {
      commits: 7,
      issues: 1,
      linesAdded: 13,
      linesRemoved: 3,
      pullRequests: 0,
      repositories: 3,
      reviews: 2,
    });
  });

  it("leaves line totals unknown when the history fetch failed", () => {
    const activity = buildDayActivity(
      [
        {
          commitCount: 1,
          occurredAt: "2026-03-11T14:30:00Z",
          repository: "zpuckeridge/blog",
        },
      ],
      [],
      [],
      [],
      [],
      false
    );

    assert.equal(activity.get("2026-03-12")?.linesAdded, null);
    assert.equal(activity.get("2026-03-12")?.linesRemoved, null);
  });
});

describe("formatContributionPopover", () => {
  it("lists commits, repositories, and line changes", () => {
    assert.equal(
      formatContributionPopover(
        day({
          commits: 1,
          issues: 0,
          linesAdded: 1200,
          linesRemoved: 1,
          pullRequests: 1,
          repositories: 2,
          reviews: 0,
        })
      ),
      [
        "12 March 2026",
        "4 contributions",
        "1 commit",
        "0 issues",
        "1 pull request",
        "0 pull request reviews",
        "2 repositories touched",
        "1,200 lines added",
        "1 line removed",
      ].join("\n")
    );
  });

  it("lists every item when the day has contributions but no counted events", () => {
    assert.equal(
      formatContributionPopover(
        day({
          commits: 0,
          issues: 0,
          linesAdded: 0,
          linesRemoved: 0,
          pullRequests: 0,
          repositories: 0,
          reviews: 0,
        })
      ),
      [
        "12 March 2026",
        "4 contributions",
        "0 commits",
        "0 issues",
        "0 pull requests",
        "0 pull request reviews",
        "0 repositories touched",
        "0 lines added",
        "0 lines removed",
      ].join("\n")
    );
  });

  it("omits line rows when they are unknown", () => {
    const text = formatContributionPopover(
      day({
        commits: 3,
        issues: 0,
        linesAdded: null,
        linesRemoved: null,
        pullRequests: 0,
        repositories: 1,
        reviews: 0,
      })
    );
    assert.equal(text.includes("line"), false);
    assert.equal(text.includes("1 repository touched"), true);
  });
});
