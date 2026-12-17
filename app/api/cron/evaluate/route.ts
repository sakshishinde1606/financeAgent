import { NextResponse } from 'next/server';
import YahooFinance from 'yahoo-finance2';
import { isCronAuthorized } from '@/lib/cron-auth';
import { getPendingScoreRows, insertSignalOutcome } from '@/lib/db';
import { computeForwardReturn, findExitBar, getMissingHorizons, normalizeDailyBars, utcDateKey } from '@/lib/forward-testing';

export const maxDuration = 60;
const MAX_TICKERS = 25;

interface ChartResponse {
  quotes?: Array<{ date: Date; close: number | null }>;
}

export async function GET(request: Request) {
  if (!isCronAuthorized(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const yahooFinance = new YahooFinance({ suppressNotices: ['yahooSurvey'], versionCheck: false });
  const pending = await getPendingScoreRows(MAX_TICKERS);
  const byTicker = new Map<string, typeof pending>();
  for (const row of pending) {
    const ticker = row.ticker.toUpperCase();
    const rows = byTicker.get(ticker) ?? [];
    rows.push(row);
    byTicker.set(ticker, rows);
  }
  let rowsEvaluated = 0;
  let rowsSkipped = 0;
  let tickersProcessed = 0;
  const errors: Array<{ ticker: string; error: string }> = [];

  for (const [ticker, rows] of byTicker) {
    tickersProcessed++;
    const earliestKey = rows.map((row) => utcDateKey(row.recorded_at)).filter((value): value is string => Boolean(value)).sort()[0];
    if (!earliestKey) {
      rowsSkipped += rows.length * 3;
      continue;
    }
    let bars: ReturnType<typeof normalizeDailyBars>;
    try {
      const chart = (await yahooFinance.chart(ticker, {
        period1: earliestKey,
        period2: new Date(),
        interval: '1d',
        return: 'array',
      })) as ChartResponse;
      bars = normalizeDailyBars(Array.isArray(chart?.quotes) ? chart.quotes : []);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error('[cron/evaluate] ticker failed', { ticker, error: message });
      errors.push({ ticker, error: message });
      continue;
    }
    for (const row of rows) {
      const missing = getMissingHorizons(row.existing_horizons);
      for (const horizon of missing) {
        const exitBar = findExitBar(bars, row.recorded_at, horizon);
        const forwardReturn = exitBar ? computeForwardReturn(row.live_price, exitBar.close) : null;
        if (!exitBar || forwardReturn === null) {
          rowsSkipped++;
          continue;
        }
        try {
          const inserted = await insertSignalOutcome({
            score_id: row.id,
            ticker,
            score: row.score,
            horizon_days: horizon,
            entry_price: row.live_price,
            exit_price: exitBar.close,
            forward_return: forwardReturn,
          });
          if (inserted) rowsEvaluated++;
          else rowsSkipped++;
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          console.error('[cron/evaluate] outcome insert failed', { ticker, score_id: row.id, horizon, error: message });
          errors.push({ ticker, error: message });
        }
      }
    }
  }

  return NextResponse.json({
    rows_evaluated: rowsEvaluated,
    rows_skipped: rowsSkipped,
    errors: errors.length,
    error_details: errors,
    tickers_processed: tickersProcessed,
  });
}
