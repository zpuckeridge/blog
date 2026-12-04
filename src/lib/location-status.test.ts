import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { activityChartHref } from "@/lib/location-status";

describe("activityChartHref", () => {
  it("opens the At work chart for work and the commute", () => {
    assert.equal(activityChartHref("work"), "/activity#at-work");
    assert.equal(activityChartHref("transit"), "/activity#at-work");
  });

  it("opens the At home chart when home or out", () => {
    assert.equal(activityChartHref("home"), "/activity#at-home");
    assert.equal(activityChartHref("away"), "/activity#at-home");
  });

  it("opens the Socialising chart for social places", () => {
    assert.equal(activityChartHref("social"), "/activity#socialising");
  });
});
