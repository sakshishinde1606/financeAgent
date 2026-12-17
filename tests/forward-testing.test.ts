import { describe, expect, it } from "vitest";
import {
  OUTCOME_HORIZONS,
  computeForwardReturn,
  findExitBar,
  getMissingHorizons,
  normalizeDailyBars,
  utcDateKey,
} from "../lib/forward-testing";

describe("utcDateKey", () => {
  it("formats valid dates as YYYY-MM-DD", () => {
    expect(utcDateKey("2026-01-05T15:30:00Z")).toBe("2026-01-05");
  });
  it("returns null for invalid dates", () => {
    expect(utcDateKey("not-a-date")).toBeNull();
  });
});

describe("normalizeDailyBars", () => {
  it("drops invalid closes and keeps the last bar per date", () => {
    const bars = normalizeDailyBars([
      { date: "2026-01-02", close: 100 },
      { date: "2026-01-03", close: null },
      { date: "2026-01-02", close: 101 },
      { date: "2026-01-04", close: 0 },
      { date: "2026-01-05", close: Number.NaN },
      { date: "2026-01-06", close: 99 },
    ]);
    expect(bars.map((bar) => bar.dateKey)).toEqual(["2026-01-02", "2026-01-06"]);
    expect(bars[0].close).toBe(101);
  });

  it("sorts bars chronologically", () => {
    const bars = normalizeDailyBars([
      { date: "2026-01-05", close: 102 },
      { date: "2026-01-02", close: 100 },
    ]);
    expect(bars.map((bar) => bar.dateKey)).toEqual(["2026-01-02", "2026-01-05"]);
  });
});

describe("findExitBar", () => {
  const bars = [
    { date: "2026-01-05", close: 100 },
    { date: "2026-01-06", close: 101 },
    { date: "2026-01-07", close: 102 },
    { date: "2026-01-08", close: 103 },
  ];

  it("returns the Nth bar strictly after the score date", () => {
    expect(findExitBar(bars, "2026-01-05", 1)?.dateKey).toBe("2026-01-06");
    expect(findExitBar(bars, "2026-01-05", 3)?.dateKey).toBe("2026-01-08");
  });

  it("ignores bars on the score date itself", () => {
    expect(findExitBar(bars, "2026-01-05T20:00:00Z", 1)?.dateKey).toBe("2026-01-06");
  });

  it("returns null when there are not enough future bars", () => {
    expect(findExitBar(bars, "2026-01-05", 4)).toBeNull();
  });

  it("rejects invalid horizons and dates", () => {
    expect(findExitBar(bars, "2026-01-05", 0)).toBeNull();
    expect(findExitBar(bars, "2026-01-05", 1.5)).toBeNull();
    expect(findExitBar(bars, "not-a-date", 1)).toBeNull();
  });
});

describe("computeForwardReturn", () => {
  it("computes simple return", () => {
    expect(computeForwardReturn(100, 110)).toBeCloseTo(0.1);
    expect(computeForwardReturn(100, 90)).toBeCloseTo(-0.1);
  });

  it("returns null for missing or non-positive prices", () => {
    expect(computeForwardReturn(null, 110)).toBeNull();
    expect(computeForwardReturn(100, null)).toBeNull();
    expect(computeForwardReturn(0, 110)).toBeNull();
    expect(computeForwardReturn(100, -5)).toBeNull();
    expect(computeForwardReturn(Number.NaN, 110)).toBeNull();
  });
});

describe("getMissingHorizons", () => {
  it("returns all horizons when none exist", () => {
    expect(getMissingHorizons(null)).toEqual([...OUTCOME_HORIZONS]);
    expect(getMissingHorizons([])).toEqual([1, 5, 20]);
  });

  it("returns only the missing horizons", () => {
    expect(getMissingHorizons([1, 20])).toEqual([5]);
    expect(getMissingHorizons([1, 5, 20])).toEqual([]);
  });
});
