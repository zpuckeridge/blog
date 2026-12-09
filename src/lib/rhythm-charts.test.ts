import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  BASELINE_SHIFT,
  brisbaneDatesEnding,
  brisbaneWeekdayIndex,
  chartDayNotch,
  buildActivityCharts,
  CHART_HISTORY_DAYS,
  countsTowardWorkChart,
  isBrisbaneWeekend,
  sleepAxisFractions,
} from "./rhythm-charts.ts";
import { emptyRhythmStore } from "./rhythms.ts";
import type { RhythmStore } from "./rhythms.ts";
import { emptyStatusHistoryStore } from "./status-history.ts";
import type { StatusHistoryStore } from "./status-history.ts";

const today = "2026-11-13";

const chartsFrom = (
  rhythms: RhythmStore,
  status: StatusHistoryStore = emptyStatusHistoryStore(),
  listens: { listenedAt: number }[] = []
) =>
  buildActivityCharts({
    listens,
    rhythms,
    status,
    todayIso: today,
  });

describe("sleep axis", () => {
  it("places 11 pm to 7 am on the 6 pm to noon scale", () => {
    const fractions = sleepAxisFractions(
      "2026-03-01T23:00:00+10:00",
      "2026-03-02T07:00:00+10:00"
    );
    assert.ok(fractions);
    assert.ok(Math.abs(fractions.start - 5 / 18) < 0.001);
    assert.ok(Math.abs(fractions.end - 13 / 18) < 0.001);
  });
});

describe("weekday index", () => {
  it("treats 9 November 2026 as Monday", () => {
    assert.equal(brisbaneWeekdayIndex("2026-11-09"), 1);
    assert.equal(brisbaneWeekdayIndex("2026-11-13"), 5);
  });

  it("gives Mondays and the first of the month a longer notch", () => {
    assert.equal(chartDayNotch("2026-11-09"), 5);
    assert.equal(chartDayNotch("2026-11-10"), 2.5);
    assert.equal(chartDayNotch("2026-12-01"), 7);
  });

  it("marks Saturday and Sunday as weekends in Brisbane", () => {
    assert.equal(isBrisbaneWeekend("2026-11-14"), true);
    assert.equal(isBrisbaneWeekend("2026-11-15"), true);
    assert.equal(isBrisbaneWeekend("2026-11-13"), false);
  });
});

describe("countsTowardWorkChart", () => {
  const rollup = {
    discordObservedMinutes: 0,
    discordOnlineMinutes: 0,
    homeMinutes: 400,
    locationObservedMinutes: 600,
    workMinutes: 0,
  };

  it("ignores weekend days with location but no work time", () => {
    assert.equal(countsTowardWorkChart("2026-11-15", rollup), false);
  });

  it("counts weekend days when work time was logged", () => {
    assert.equal(
      countsTowardWorkChart("2026-11-15", { ...rollup, workMinutes: 45 }),
      true
    );
  });

  it("keeps weekday location samples even with zero work", () => {
    assert.equal(countsTowardWorkChart("2026-11-12", rollup), true);
  });
});

describe("buildActivityCharts", () => {
  it("compares the step average with 30 days earlier", () => {
    const rhythms = emptyRhythmStore();
    const historyDates = brisbaneDatesEnding(today, CHART_HISTORY_DAYS);

    for (const [index, date] of historyDates.entries()) {
      if (date === today) {
        continue;
      }
      const day = rhythms.days[date] ?? {
        idempotencyKeys: [],
        meals: { snacks: [] },
      };
      day.steps = index < BASELINE_SHIFT - 1 ? 10_000 : 8000;
      rhythms.days[date] = day;
    }

    const { movement } = chartsFrom(rhythms);
    assert.equal(movement.points.length, 30);
    assert.equal(movement.headline, "8,000 steps");
    assert.equal(movement.delta, "Δ −2,000 steps");
    assert.equal(movement.points.at(-1)?.bar, null);
    assert.equal(movement.points.at(-2)?.bar, 8000);
  });

  it("leaves a missed shortcut as a gap", () => {
    const rhythms = emptyRhythmStore();
    rhythms.days["2026-11-12"] = {
      idempotencyKeys: [],
      meals: { snacks: [] },
      steps: 4000,
    };

    const { movement } = chartsFrom(rhythms);
    const logged = movement.points.filter((point) => point.bar !== null);
    assert.equal(logged.length, 1);
    assert.equal(movement.headline, "1 day logged");
    assert.equal(movement.delta, null);
  });

  it("averages healthy meals as a share", () => {
    const rhythms = emptyRhythmStore();
    const seed = chartsFrom(rhythms);
    for (const point of seed.meals.points.slice(-8, -1)) {
      rhythms.days[point.date] = {
        idempotencyKeys: [],
        meals: { breakfast: "healthy", lunch: "unhealthy", snacks: [] },
      };
    }

    const { meals } = chartsFrom(rhythms);
    assert.equal(meals.headline, "50% healthy");
    assert.equal(meals.mark, "bars");
    assert.equal(meals.stacked, true);
    const logged = meals.points.find((point) => point.healthy !== null);
    assert.equal(logged?.healthy, 1);
    assert.equal(logged?.unhealthy, 1);
  });

  it("stacks time at work under time away from home", () => {
    const status = emptyStatusHistoryStore();
    status.days["2026-11-12"] = {
      discordObservedMinutes: 0,
      discordOnlineMinutes: 0,
      homeMinutes: 400,
      locationObservedMinutes: 800,
      workMinutes: 300,
    };

    const { place } = chartsFrom(emptyRhythmStore(), status);
    const day = place.points.find((point) => point.date === "2026-11-12");
    assert.equal(place.mark, "bars");
    assert.equal(place.stacked, true);
    assert.equal(place.stackPalette, "place");
    assert.equal(day?.bar, 400);
    assert.equal(day?.healthy, 300);
    assert.equal(day?.unhealthy, 100);
  });

  it("omits weekend days from the at-work chart unless work time was logged", () => {
    const status = emptyStatusHistoryStore();
    status.days["2026-11-08"] = {
      discordObservedMinutes: 0,
      discordOnlineMinutes: 0,
      homeMinutes: 500,
      locationObservedMinutes: 700,
      workMinutes: 0,
    };
    status.days["2026-11-09"] = {
      discordObservedMinutes: 0,
      discordOnlineMinutes: 0,
      homeMinutes: 100,
      locationObservedMinutes: 220,
      workMinutes: 90,
    };

    const { place, weekWork } = chartsFrom(emptyRhythmStore(), status);
    const saturday = place.points.find((point) => point.date === "2026-11-08");
    const sunday = place.points.find((point) => point.date === "2026-11-09");
    assert.equal(saturday?.bar, null);
    assert.equal(saturday?.healthy, null);
    assert.equal(sunday?.bar, 120);
    assert.equal(sunday?.healthy, 90);
    assert.equal(sunday?.unhealthy, 30);
    assert.equal(weekWork.days[5]?.text, "–");
  });

  it("stacks time at home under time away from home", () => {
    const status = emptyStatusHistoryStore();
    status.days["2026-11-12"] = {
      discordObservedMinutes: 0,
      discordOnlineMinutes: 0,
      homeMinutes: 500,
      locationObservedMinutes: 900,
      workMinutes: 200,
    };

    const { home } = chartsFrom(emptyRhythmStore(), status);
    const day = home.points.find((point) => point.date === "2026-11-12");
    assert.equal(home.mark, "bars");
    assert.equal(home.stacked, true);
    assert.equal(home.stackPalette, "place");
    assert.equal(day?.bar, 900);
    assert.equal(day?.healthy, 500);
    assert.equal(day?.unhealthy, 400);
  });

  it("counts a silent day inside the listening history as zero", () => {
    const first = Date.parse("2026-11-10T12:00:00+10:00");
    const third = Date.parse("2026-11-12T12:00:00+10:00");
    const { attention } = chartsFrom(
      emptyRhythmStore(),
      emptyStatusHistoryStore(),
      [{ listenedAt: first }, { listenedAt: third }]
    );
    const byDate = new Map(
      attention.points.map((point) => [point.date, point.bar])
    );

    assert.equal(byDate.get("2026-11-10"), 1);
    assert.equal(byDate.get("2026-11-11"), 0);
    assert.equal(byDate.get("2026-11-12"), 1);
    assert.equal(byDate.get("2026-11-09"), null);
  });

  it("names the weekday with the most time at work", () => {
    const status = emptyStatusHistoryStore();
    for (const date of ["2026-11-10", "2026-11-03"]) {
      status.days[date] = {
        discordObservedMinutes: 0,
        discordOnlineMinutes: 0,
        homeMinutes: 0,
        locationObservedMinutes: 480,
        workMinutes: 480,
      };
    }
    status.days["2026-11-09"] = {
      discordObservedMinutes: 0,
      discordOnlineMinutes: 0,
      homeMinutes: 0,
      locationObservedMinutes: 60,
      workMinutes: 60,
    };

    const week = chartsFrom(emptyRhythmStore(), status).weekWork;
    assert.equal(week.headline, "Most on Tuesday");
    assert.equal(week.days[1]?.peak, true);
    assert.equal(week.days[0]?.label, "Mon");
  });

  it("marks rhythm charts empty when nothing has been logged", () => {
    const charts = chartsFrom(emptyRhythmStore());
    const series = [
      charts.movement,
      charts.workouts,
      charts.drinks,
      charts.coffee,
      charts.meals,
      charts.mood,
      charts.weight,
      charts.reading,
      charts.home,
      charts.place,
      charts.attention,
      charts.afterTen,
    ] as const;
    for (const chart of series) {
      assert.equal(chart.empty, true, "expected bar series to be empty");
    }
    assert.equal(charts.sleep.empty, true);
    assert.equal(charts.vices.empty, true);
    assert.equal(charts.people.empty, true);
    assert.equal(charts.weekWork.empty, true);
    assert.equal(charts.weekSteps, null);
  });

  it("hides the late-night chart until a night has been sampled", () => {
    const rhythms = emptyRhythmStore();
    rhythms.days["2026-11-13"] = {
      bedAt: "2026-11-12T23:00:00+10:00",
      idempotencyKeys: [],
      meals: { snacks: [] },
      wokeAt: "2026-11-13T07:00:00+10:00",
    };

    const withoutLate = chartsFrom(rhythms).afterTen;
    assert.equal(withoutLate.empty, true);
    assert.equal(withoutLate.headline, null);

    const status = emptyStatusHistoryStore();
    status.days["2026-11-13"] = {
      discordLateMinutes: 40,
      discordObservedMinutes: 40,
      discordOnlineMinutes: 40,
      homeMinutes: 0,
      locationObservedMinutes: 0,
      workMinutes: 0,
    };
    const withLate = chartsFrom(rhythms, status).afterTen;
    assert.equal(withLate.empty, false);
    const latest = withLate.points.at(-1);
    assert.equal(latest?.bar, 40);
  });
});
