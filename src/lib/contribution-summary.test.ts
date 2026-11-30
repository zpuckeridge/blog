import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  buildContributionSummaryLines,
  repositoryCountFromCommitContributions,
} from "@/lib/contribution-summary";
import { parseCursorUsageSnapshot } from "@/lib/cursor-usage-snapshot";

describe("contribution summary", () => {
  it("formats the headline and commit stats for the current year", () => {
    const result = buildContributionSummaryLines({
      cursorUsage: null,
      year: 2026,
      yearStats: {
        repositoryCount: 42,
        totalCommits: 1234,
        year: 2026,
      },
      yearTotalContributions: 4082,
    });

    assert.equal(result.headline, "4,082 contributions in 2026");
    assert.deepEqual(result.details, ["1,234 commits across 42 repositories"]);
  });

  it("omits commit stats when the year does not match", () => {
    const result = buildContributionSummaryLines({
      cursorUsage: null,
      year: 2026,
      yearStats: {
        repositoryCount: 4,
        totalCommits: 10,
        year: 2025,
      },
      yearTotalContributions: 2,
    });

    assert.deepEqual(result.details, []);
  });

  it("appends Cursor token lines when KV data is present", () => {
    const snapshot = parseCursorUsageSnapshot(
      JSON.stringify({ totalTokens: 1_200_000, todayTokens: 42_000 })
    );
    assert.ok(snapshot);

    const result = buildContributionSummaryLines({
      cursorUsage: snapshot,
      year: 2026,
      yearStats: null,
      yearTotalContributions: 1,
    });

    assert.equal(
      result.details[0],
      "1,200,000 Cursor tokens all time · 42,000 today"
    );
  });

  it("counts repositories with at least one commit", () => {
    assert.equal(
      repositoryCountFromCommitContributions([
        { contributions: { totalCount: 3 } },
        { contributions: { totalCount: 0 } },
        { contributions: { totalCount: 1 } },
      ]),
      2
    );
  });
});

describe("cursor usage snapshot", () => {
  it("rejects invalid JSON and missing totals", () => {
    assert.equal(parseCursorUsageSnapshot(null), null);
    assert.equal(parseCursorUsageSnapshot("not-json"), null);
    assert.equal(
      parseCursorUsageSnapshot(JSON.stringify({ todayTokens: 1 })),
      null
    );
  });
});
