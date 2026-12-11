import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  BASELINE_SHIFT,
  brisbaneDatesEnding,
  brisbaneWeekdayIndex,
  buildActivityCharts,
  CHART_HISTORY_DAYS,
  countsTowardWorkChart,
  isBrisbaneWeekend,
  sleepAxisFractions,
} from "./rhythm-charts.ts";
import { addBrisbaneDays, emptyRhythmStore } from "./rhythms.ts";
import type { RhythmStore } from "./rhythms.ts";
import { emptyStatusHistoryStore } from "./status-history.ts";
import type { StatusHistoryStore } from "./status-history.ts";

const today = "2026-11-13";

const chartsFrom = (
  rhythms: RhythmStore,
  status: StatusHistoryStore = emptyStatusHistoryStore(),
  listens: { artist?: string; listenedAt: number }[] = []
) =>
  buildActivityCharts({
    listens,
    rhythms,
    status,
    todayIso: today,
  });

const lastDate = (points: readonly { date: string }[]): string | undefined =>
  points.at(-1)?.date;

const includesDate = (
  points: readonly { date: string }[],
  date: string
): boolean => points.some((point) => point.date === date);

const atBrisbaneHour = (isoDate: string, hour: string): number =>
  Date.parse(`${isoDate}T${hour}:00+10:00`);

const chartsLoggedNextMorning = () => {
  const yesterday = "2026-11-12";
  const rhythms = emptyRhythmStore();
  rhythms.days[yesterday] = {
    alcohol: false,
    bedAt: "2026-11-11T23:00:00+10:00",
    coffees: 2,
    hungOutInPerson: true,
    hungOutOnline: false,
    idempotencyKeys: [],
    meals: { breakfast: "healthy", snacks: [] },
    mood: 4,
    readMinutes: 20,
    smoked: false,
    wokeAt: "2026-11-12T07:00:00+10:00",
  };
  rhythms.days[today] = {
    alcohol: true,
    bedAt: "2026-11-12T23:00:00+10:00",
    coffees: 9,
    hungOutInPerson: false,
    hungOutOnline: true,
    idempotencyKeys: [],
    meals: { breakfast: "unhealthy", snacks: [] },
    mood: 1,
    readMinutes: 5,
    smoked: true,
    wokeAt: "2026-11-13T07:00:00+10:00",
  };

  const rollup = {
    discordLateMinutes: 15,
    discordObservedMinutes: 15,
    discordOnlineMinutes: 15,
    homeMinutes: 100,
    locationObservedMinutes: 200,
    workMinutes: 80,
  };
  const status = emptyStatusHistoryStore();
  status.days[today] = rollup;
  status.days[yesterday] = {
    ...rollup,
    homeMinutes: 400,
    locationObservedMinutes: 700,
    workMinutes: 300,
  };

  return chartsFrom(rhythms, status, [
    { listenedAt: Date.parse("2026-11-13T09:00:00+10:00") },
  ]);
};

const logNight = (
  rhythms: RhythmStore,
  wakeDate: string,
  bedClock: string,
  wakeClock: string,
  bedOnWakeDate = false
) => {
  const bedDate = bedOnWakeDate ? wakeDate : addBrisbaneDays(wakeDate, -1);
  rhythms.days[wakeDate] = {
    bedAt: `${bedDate}T${bedClock}:00+10:00`,
    idempotencyKeys: [],
    meals: { snacks: [] },
    wokeAt: `${wakeDate}T${wakeClock}:00+10:00`,
  };
};

describe("sleep average", () => {
  it("keeps the average hidden until seven nights", () => {
    const rhythms = emptyRhythmStore();
    for (const date of brisbaneDatesEnding("2026-11-12", 6)) {
      logNight(rhythms, date, "23:00", "07:00");
    }

    const last = chartsFrom(rhythms).sleep.nights.at(-1);
    assert.equal(last?.start === null, false);
    assert.equal(last?.averageStart, null);
    assert.equal(last?.averageEnd, null);
  });

  it("averages bedtime and wake time over the trailing 30 nights", () => {
    const rhythms = emptyRhythmStore();
    const history = brisbaneDatesEnding("2026-11-12", CHART_HISTORY_DAYS);
    for (const [index, date] of history.entries()) {
      const early = index < BASELINE_SHIFT;
      logNight(
        rhythms,
        date,
        early ? "23:00" : "00:00",
        early ? "07:00" : "08:00",
        !early
      );
    }

    const {
      sleep: { nights },
    } = chartsFrom(rhythms);
    const [first] = nights;
    const last = nights.at(-1);
    assert.ok(last);
    assert.ok(Math.abs((last.averageStart ?? 0) - 6 / 18) < 0.001);
    assert.ok(Math.abs((last.averageEnd ?? 0) - 14 / 18) < 0.001);
    assert.ok(first?.averageStart);
    assert.ok(first.averageStart < (last.averageStart ?? 0));
  });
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
    assert.equal(movement.points.at(-1)?.date, "2026-11-12");
    assert.equal(movement.points.at(-1)?.bar, 8000);
    assert.equal(
      movement.points.some((point) => point.date === today),
      false
    );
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
    assert.equal(attention.note, null);
  });

  it("describes artists over the 30 days through yesterday", () => {
    const { attention } = chartsFrom(
      emptyRhythmStore(),
      emptyStatusHistoryStore(),
      [
        { artist: "Mitski", listenedAt: atBrisbaneHour("2026-11-12", "12:00") },
        { artist: "Mitski", listenedAt: atBrisbaneHour("2026-11-11", "12:00") },
        { artist: "mitski", listenedAt: atBrisbaneHour("2026-11-10", "12:00") },
        { artist: "Adele", listenedAt: atBrisbaneHour("2026-11-09", "12:00") },
        { artist: "Mitski", listenedAt: atBrisbaneHour("2026-11-13", "09:00") },
        { artist: "Old", listenedAt: atBrisbaneHour("2026-10-01", "12:00") },
      ]
    );

    assert.equal(
      attention.note,
      "2 artists in 30 days. Mitski is 75% of plays."
    );
  });

  it("names the only artist in that window", () => {
    const { attention } = chartsFrom(
      emptyRhythmStore(),
      emptyStatusHistoryStore(),
      [
        {
          artist: "Mitski",
          listenedAt: Date.parse("2026-11-12T12:00:00+10:00"),
        },
        {
          artist: "Adele",
          listenedAt: Date.parse("2026-11-13T12:00:00+10:00"),
        },
      ]
    );

    assert.equal(attention.note, "Mitski is every play in 30 days.");
  });

  it("breaks an artist tie toward the more recent play", () => {
    const { attention } = chartsFrom(
      emptyRhythmStore(),
      emptyStatusHistoryStore(),
      [
        { artist: "Mitski", listenedAt: atBrisbaneHour("2026-11-10", "12:00") },
        { artist: "Mitski", listenedAt: atBrisbaneHour("2026-11-11", "12:00") },
        { artist: "Adele", listenedAt: atBrisbaneHour("2026-11-11", "13:00") },
        { artist: "Adele", listenedAt: atBrisbaneHour("2026-11-12", "12:00") },
      ]
    );

    assert.equal(
      attention.note,
      "2 artists in 30 days. Adele is 50% of plays."
    );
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
    assert.equal(week.days[1]?.delta, null);
  });

  it("compares each weekday with that weekday in the previous 30 days", () => {
    const status = emptyStatusHistoryStore();
    const log = (date: string, minutes: number) => {
      status.days[date] = {
        discordObservedMinutes: 0,
        discordOnlineMinutes: 0,
        homeMinutes: 0,
        locationObservedMinutes: minutes,
        workMinutes: minutes,
      };
    };

    for (const date of [
      "2026-10-20",
      "2026-10-27",
      "2026-11-03",
      "2026-11-10",
    ]) {
      log(date, 480);
    }
    for (const date of [
      "2026-09-15",
      "2026-09-22",
      "2026-09-29",
      "2026-10-06",
      "2026-10-13",
    ]) {
      log(date, 240);
    }
    log("2026-11-09", 60);
    log("2026-11-11", 90);
    log("2026-10-07", 90);

    const week = chartsFrom(emptyRhythmStore(), status).weekWork;
    const [monday, tuesday, wednesday] = week.days;
    assert.equal(tuesday?.text, "8.0 h");
    assert.equal(tuesday?.delta, "+4.0 h");
    assert.equal(tuesday?.title, "Tue, 8 hours. Δ +4 hours");
    assert.equal(monday?.delta, null);
    assert.equal(wednesday?.delta, "0 m");
    assert.equal(wednesday?.title, "Wed, 1 hour 30 minutes. Δ 0 minutes");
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

  it("ends logged charts on yesterday", () => {
    const charts = chartsLoggedNextMorning();
    const yesterday = "2026-11-12";
    assert.equal(lastDate(charts.coffee.points), yesterday);
    assert.equal(charts.coffee.points.at(-1)?.bar, 2);
    assert.equal(lastDate(charts.meals.points), yesterday);
    assert.equal(charts.meals.points.at(-1)?.healthy, 1);
    assert.equal(lastDate(charts.mood.points), yesterday);
    assert.equal(charts.mood.points.at(-1)?.bar, 4);
    assert.equal(lastDate(charts.reading.points), yesterday);
    assert.equal(charts.reading.points.at(-1)?.bar, 20);
    assert.equal(lastDate(charts.sleep.nights), yesterday);
    assert.notEqual(charts.sleep.nights.at(-1)?.start, null);
    assert.equal(charts.sleep.nights.at(-1)?.averageStart, null);
    assert.equal(charts.vices.rows[0]?.cells.at(-1)?.state, "off");
    assert.equal(charts.vices.rows[1]?.cells.at(-1)?.state, "off");
    assert.equal(charts.people.rows[0]?.cells.at(-1)?.state, "on");
    assert.equal(charts.people.rows[1]?.cells.at(-1)?.state, "off");
    assert.equal(includesDate(charts.coffee.points, today), false);
    assert.equal(includesDate(charts.sleep.nights, today), false);
  });

  it("keeps today on charts that record themselves", () => {
    const charts = chartsLoggedNextMorning();
    assert.equal(lastDate(charts.place.points), today);
    assert.equal(lastDate(charts.home.points), today);
    assert.equal(lastDate(charts.attention.points), today);
    assert.equal(charts.attention.points.at(-1)?.bar, 1);
    assert.equal(lastDate(charts.afterTen.points), today);
    assert.equal(charts.afterTen.points.at(-1)?.bar, 15);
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
