import { utcDateKey } from "@/lib/forward-testing";

export type SignalBucketKey = "bearish" | "neutral" | "bullish";

export interface SignalOutcomeRow {
  score_id: number;
  ticker: string;
  score: number;
  horizon_days: number;
  forward_return: number;
  recorded_at: string | Date;
}

export interface SignalBucketStats {
  key: SignalBucketKey;
  label: string;
  n: number;
  hit_rate: number | null;
  average_return: number | null;
  median_return: number | null;
  small_sample: boolean;
}

export interface SignalStats {
  n_total: number;
  buckets: Record<SignalBucketKey, SignalBucketStats>;
  baseline: { n: number; average_return: number | null; positive_rate: number | null; };
}
const BUCKET_LABELS: Record<SignalBucketKey, string> = {
  bearish: "Bearish (<40)",
  neutral: "Neutral (40-60)",
  bullish: "Bullish (>60)",
};

function recordedTime(value: string | Date): number {
  const date = value instanceof Date ? value : new Date(value);
  return date.getTime();
}

export function dedupeOutcomesByTickerDay(rows: SignalOutcomeRow[]): SignalOutcomeRow[] {
  const latest = new Map<string, { row: SignalOutcomeRow; time: number; scoreId: number }>();
  for (const row of rows) {
    const dateKey = utcDateKey(row.recorded_at);
    const time = recordedTime(row.recorded_at);
    if (!dateKey || !Number.isFinite(time) || !Number.isFinite(row.forward_return)) continue;
    const key = `${row.ticker.toUpperCase()}|${dateKey}`;
    const current = latest.get(key);
    const scoreId = Number.isFinite(row.score_id) ? row.score_id : -1;
    if (!current || time > current.time || (time === current.time && scoreId > current.scoreId)) {
      latest.set(key, { row, time, scoreId });
    }
  }
  return Array.from(latest.values()).map((item) => item.row);
}

export function classifySignalScore(score: number): SignalBucketKey {
  if (score < 40) return "bearish";
  if (score > 60) return "bullish";
  return "neutral";
}

export function isSignalHit(bucket: SignalBucketKey, forwardReturn: number): boolean {
  if (bucket === "bullish") return forwardReturn > 0;
  if (bucket === "bearish") return forwardReturn < 0;
  return Math.abs(forwardReturn) < 0.01;
}

function average(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[middle];
  return (sorted[middle - 1] + sorted[middle]) / 2;
}

function summarizeBucket(rows: SignalOutcomeRow[], key: SignalBucketKey): SignalBucketStats {
  const returns = rows.map((row) => row.forward_return);
  const hits = returns.filter((value) => isSignalHit(key, value)).length;
  return {
    key,
    label: BUCKET_LABELS[key],
    n: rows.length,
    hit_rate: rows.length > 0 ? hits / rows.length : null,
    small_sample: rows.length < 30,
    average_return: average(returns),
    median_return: median(returns),
  };
}

export function computeSignalStats(rows: SignalOutcomeRow[]): SignalStats {
  const deduped = dedupeOutcomesByTickerDay(rows);
  const grouped: Record<SignalBucketKey, SignalOutcomeRow[]> = {
    bearish: [],
    neutral: [],
    bullish: [],
  };
  for (const row of deduped) {
    grouped[classifySignalScore(row.score)].push(row);
  }

  const allReturns = deduped.map((row) => row.forward_return);
  const positiveCount = allReturns.filter((value) => value > 0).length;

  return {
    n_total: deduped.length,
    buckets: {
      bearish: summarizeBucket(grouped.bearish, 'bearish'),
      neutral: summarizeBucket(grouped.neutral, 'neutral'),
      bullish: summarizeBucket(grouped.bullish, 'bullish'),
    },
    baseline: {
      n: deduped.length,
      average_return: average(allReturns),
      positive_rate: deduped.length > 0 ? positiveCount / deduped.length : null,
    },
  };
}
