import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/cron-auth";
import { getWatchlist } from "@/lib/db";
import { analyzeAsset } from "@/lib/analyze";

export const maxDuration = 60;
const MAX_TICKERS = 25;

interface WatchlistRow { ticker: string; }

export async function GET(request: Request) {
  if (!isCronAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const watchlist = (await getWatchlist()) as WatchlistRow[];
  const results: Array<{ ticker: string; ok: boolean; score?: number; error?: string }> = [];
  let scored = 0;
  let failed = 0;

  for (const { ticker } of watchlist.slice(0, MAX_TICKERS)) {
    const outcome = await analyzeAsset(ticker);
    if (outcome.ok) {
      scored++;
      results.push({ ticker, ok: true, score: outcome.data.sentiment_score });
    } else {
      failed++;
      console.error("[cron/rescore-watchlist] ticker failed", { ticker, error: outcome.error });
      results.push({ ticker, ok: false, error: outcome.error });
    }
  }

  return NextResponse.json({
    tickers_processed: results.length,
    tickers_skipped: Math.max(0, watchlist.length - MAX_TICKERS),
    scored,
    failed,
    results,
  });
}
