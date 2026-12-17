export const OUTCOME_HORIZONS = [1, 5, 20] as const;
export type OutcomeHorizon = (typeof OUTCOME_HORIZONS)[number];

export interface DailyBar {
  date: Date | string;
  close: number | null | undefined;
}

export interface NormalizedDailyBar {
  date: Date;
  dateKey: string;
  close: number;
}

export function utcDateKey(value: Date | string): string | null {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 10);
}

export function normalizeDailyBars(bars: DailyBar[]): NormalizedDailyBar[] {
  const byDate = new Map<string, NormalizedDailyBar>();
  for (const bar of bars) {
    const dateKey = utcDateKey(bar.date);
    const close = bar.close;
    if (!dateKey || typeof close !== "number" || !Number.isFinite(close) || close <= 0) continue;
    byDate.set(dateKey, {
      date: bar.date instanceof Date ? bar.date : new Date(bar.date),
      dateKey,
      close,
    });
  }
  return Array.from(byDate.values()).sort((a, b) => a.dateKey.localeCompare(b.dateKey));
}

export function findExitBar(
  bars: DailyBar[],
  scoreDate: Date | string,
  horizonDays: number
): NormalizedDailyBar | null {
  const scoreDateKey = utcDateKey(scoreDate);
  if (!scoreDateKey || !Number.isInteger(horizonDays) || horizonDays < 1) return null;
  const barsAfterScore = normalizeDailyBars(bars).filter((bar) => bar.dateKey > scoreDateKey);
  return barsAfterScore[horizonDays - 1] ?? null;
}

export function computeForwardReturn(
  entryPrice: number | null | undefined,
  exitPrice: number | null | undefined
): number | null {
  if (entryPrice == null || exitPrice == null) return null;
  if (!Number.isFinite(entryPrice) || !Number.isFinite(exitPrice)) return null;
  if (entryPrice <= 0 || exitPrice <= 0) return null;
  return exitPrice / entryPrice - 1;
}

export function getMissingHorizons(existing: number[] | null | undefined): OutcomeHorizon[] {
  const present = new Set(existing ?? []);
  return OUTCOME_HORIZONS.filter((horizon) => !present.has(horizon));
}