// app/api/history/route.ts
import { NextRequest, NextResponse } from "next/server";
import { insertScore, getHistory, getAllLatest, pruneOld } from "@/lib/db";

// ── POST /api/history ─────────────────────────────────────
// Called automatically after every successful analysis.
// Body: { ticker, score, live_price, rsi, macd_status, finbert, anomaly }
// Note: "finbert" is the legacy DB column name for the lexicon sentiment score.
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();

    if (!body.ticker || body.score == null || body.live_price == null) {
      return NextResponse.json({ error: "ticker, score, live_price required" }, { status: 400 });
    }

    await insertScore({
      ticker:      body.ticker,
      score:       Math.round(body.score),
      live_price:  body.live_price,
      rsi:         body.rsi,
      macd_status: body.macd_status,
      finbert:     body.finbert,
      anomaly:     body.anomaly ?? false,
    });

    // Prune old records on write (cheap, infrequent)
    await pruneOld(90);

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[history] write error:", err);
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}

// ── GET /api/history?ticker=AAPL&days=30 ─────────────────
// Returns array of score records for the chart.
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const ticker = searchParams.get("ticker");
    const days   = parseInt(searchParams.get("days") || "30", 10);

    if (!ticker) {
      // No ticker → return latest score for all tracked tickers
      const all = await getAllLatest();
      return NextResponse.json({ all });
    }

    const records = await getHistory(ticker, Math.min(days, 90));

    return NextResponse.json({
      ticker: ticker.toUpperCase(),
      days,
      count: records.length,
      records,
    });
  } catch (err) {
    console.error("[history] read error:", err);
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
