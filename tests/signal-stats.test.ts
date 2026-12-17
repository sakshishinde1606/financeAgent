import { describe, expect, it } from "vitest";
import {
  classifySignalScore,
  computeSignalStats,
  dedupeOutcomesByTickerDay,
  isSignalHit,
  type SignalOutcomeRow,
} from "../lib/signal-stats";

const row = (overrides: Partial<SignalOutcomeRow> = {}): SignalOutcomeRow => ({
  score_id: 1, ticker: "AAPL", score: 75, horizon_days: 5, forward_return: 0.02,
  recorded_at: "2026-01-05T15:00:00Z", ...overrides,
});

describe("classifySignalScore", () => {
  it("classifies scores at bucket boundaries", () => {
    expect(classifySignalScore(39)).toBe("bearish");
    expect(classifySignalScore(40)).toBe("neutral");
    expect(classifySignalScore(60)).toBe("neutral");
    expect(classifySignalScore(61)).toBe("bullish");
  });
});

describe("isSignalHit", () => {
  it("uses bucket-specific hit rules", () => {
    expect(isSignalHit("bullish", 0.01)).toBe(true);
    expect(isSignalHit("bullish", 0)).toBe(false);
    expect(isSignalHit("bearish", -0.01)).toBe(true);
    expect(isSignalHit("bearish", 0)).toBe(false);
    expect(isSignalHit("neutral", 0.005)).toBe(true);
    expect(isSignalHit("neutral", 0.02)).toBe(false);
  });
});

describe("dedupeOutcomesByTickerDay", () => {
  it("keeps the latest row per ticker and UTC day", () => {
    const deduped = dedupeOutcomesByTickerDay([
      row({ score_id: 1, recorded_at: "2026-01-05T14:00:00Z", forward_return: 0.01 }),
      row({ score_id: 2, recorded_at: "2026-01-05T20:00:00Z", forward_return: 0.05 }),
      row({ ticker: "msft", score_id: 3, recorded_at: "2026-01-05T15:00:00Z" }),
      row({ score_id: 4, recorded_at: "2026-01-06T15:00:00Z", forward_return: -0.02 }),
    ]);
    expect(deduped).toHaveLength(3);
    expect(deduped.find((item) => item.score_id === 2)?.forward_return).toBe(0.05);
    expect(deduped.find((item) => item.score_id === 1)).toBeUndefined();
  });

  it("skips rows with invalid returns or dates", () => {
    const deduped = dedupeOutcomesByTickerDay([
      row({ forward_return: Number.NaN }),
      row({ recorded_at: "not-a-date" }),
      row({ score_id: 5, recorded_at: "2026-01-07T15:00:00Z" }),
    ]);
    expect(deduped.map((item) => item.score_id)).toEqual([5]);
  });
});

describe("computeSignalStats", () => {
  it("computes bucket and baseline statistics after deduping", () => {
    const stats = computeSignalStats([
      row({ score_id: 1, ticker: "AAPL", score: 80, forward_return: 0.10 }),
      row({ score_id: 2, ticker: "MSFT", score: 70, forward_return: -0.02 }),
      row({ score_id: 3, ticker: "TSLA", score: 50, forward_return: 0.005 }),
      row({ score_id: 4, ticker: "NVDA", score: 20, forward_return: -0.08 }),
      row({ score_id: 1, ticker: "AAPL", score: 80, forward_return: 0.10 }),
    ]);
    expect(stats.n_total).toBe(4);
    expect(stats.buckets.bullish.n).toBe(2);
    expect(stats.buckets.bullish.hit_rate).toBeCloseTo(0.5);
    expect(stats.buckets.bullish.average_return).toBeCloseTo(0.04);
    expect(stats.buckets.bullish.small_sample).toBe(true);
    expect(stats.buckets.bearish.n).toBe(1);
    expect(stats.buckets.bearish.hit_rate).toBe(1);
    expect(stats.buckets.neutral.n).toBe(1);
    expect(stats.buckets.neutral.hit_rate).toBe(1);
    expect(stats.baseline.n).toBe(4);
    expect(stats.baseline.positive_rate).toBeCloseTo(0.5);
    expect(stats.baseline.average_return).toBeCloseTo(0.00125, 5);
  });

  it("returns null rates for empty input", () => {
    const stats = computeSignalStats([]);
    expect(stats.n_total).toBe(0);
    expect(stats.baseline.average_return).toBeNull();
    expect(stats.baseline.positive_rate).toBeNull();
    expect(stats.buckets.bullish.hit_rate).toBeNull();
    expect(stats.buckets.bullish.median_return).toBeNull();
  });
});
